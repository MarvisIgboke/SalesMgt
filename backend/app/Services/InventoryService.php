<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\BusinessSetting;
use App\Models\InventoryBalance;
use App\Models\InventoryTransaction;
use App\Models\Notification;
use App\Models\Product;
use App\Models\StockAdjustment;
use App\Models\StockBatch;
use App\Models\StockTransfer;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class InventoryService
{
    public function __construct(private readonly BatchNumberGenerator $batchNumbers)
    {
    }

    public function thresholdFor(int $productId, ?int $variantId): ?float
    {
        $product = Product::query()->select('id', 'low_stock_threshold')->find($productId);

        return $product?->low_stock_threshold === null ? null : (float) $product->low_stock_threshold;
    }

    /**
     * Emit per-product low-stock notifications when a balance crosses below its
     * own threshold (only on the downward crossing, so alerts are not repeated).
     */
    private function notifyLowStock(InventoryBalance $balance, float $previousQuantity): void
    {
        $product = Product::query()
            ->select('id', 'name', 'business_id', 'low_stock_threshold')
            ->find($balance->product_id);

        if ($product === null || $product->low_stock_threshold === null) {
            return;
        }

        $threshold = (float) $product->low_stock_threshold;
        $quantity = round((float) $balance->quantity, 3);

        if ($quantity > $threshold || $previousQuantity <= $threshold) {
            return;
        }

        if (! $this->lowStockAlertsEnabled()) {
            return;
        }

        $branchId = (int) $balance->branch_id;
        $businessId = TenantContext::businessId() ?? ($product->business_id === null ? null : (int) $product->business_id);

        if ($businessId === null) {
            return;
        }

        $recipients = User::query()
            ->where('business_id', $businessId)
            ->where('is_active', true)
            ->permission(['inventory.view', 'products.view'])
            ->get();

        foreach ($recipients as $recipient) {
            if (! $recipient->hasBranchAccess($branchId)) {
                continue;
            }

            Notification::notify(
                $recipient->id,
                'inventory.low_stock',
                'Low stock alert',
                sprintf(
                    '%s is low on stock: %s remaining (reorder at %s).',
                    $product->name,
                    $this->formatQuantity($quantity),
                    $this->formatQuantity($threshold),
                ),
                [
                    'product_id' => (int) $product->id,
                    'branch_id' => $branchId,
                    'quantity' => $quantity,
                    'threshold' => $threshold,
                ],
                $branchId,
            );
        }
    }

    private function lowStockAlertsEnabled(): bool
    {
        $preferences = BusinessSetting::value('preferences');

        if (! is_array($preferences) || ! array_key_exists('low_stock_alerts', $preferences)) {
            return true;
        }

        return (bool) $preferences['low_stock_alerts'];
    }

    private function formatQuantity(float $value): string
    {
        return rtrim(rtrim(number_format($value, 3, '.', ''), '0'), '.');
    }

    public function balance(int $branchId, int $productId, ?int $variantId, bool $lock = false): InventoryBalance
    {
        $query = InventoryBalance::query()
            ->where('branch_id', $branchId)
            ->where('product_id', $productId)
            ->where('variant_id', $variantId);

        if ($lock) {
            $query->lockForUpdate();
        }

        $balance = $query->first();

        if ($balance !== null) {
            return $balance;
        }

        InventoryBalance::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => $branchId,
            'product_id' => $productId,
            'variant_id' => $variantId,
            'quantity' => 0,
            'low_stock_threshold' => $this->thresholdFor($productId, $variantId),
        ]);

        return $this->balance($branchId, $productId, $variantId, $lock);
    }

    /**
     * Branch-wide inventory snapshot: total quantity and cost value plus per-line detail.
     *
     * @return array{quantity: float, value: float, lines: array<int, array{product_id: int, variant_id: int|null, quantity: float, value: float}>}
     */
    public function branchSnapshot(int $branchId): array
    {
        $balances = InventoryBalance::query()
            ->where('branch_id', $branchId)
            ->with(['product:id,cost_price', 'variant:id,cost_price'])
            ->get();

        $quantity = 0.0;
        $value = 0.0;
        $lines = [];

        foreach ($balances as $balance) {
            $unitCost = (float) ($balance->variant?->cost_price ?? $balance->product?->cost_price ?? 0);
            $lineQty = (float) $balance->quantity;
            $lineValue = round($lineQty * $unitCost, 2);

            $quantity += $lineQty;
            $value += $lineValue;

            if ($lineQty != 0.0) {
                $lines[] = [
                    'product_id' => (int) $balance->product_id,
                    'variant_id' => $balance->variant_id === null ? null : (int) $balance->variant_id,
                    'quantity' => round($lineQty, 3),
                    'value' => $lineValue,
                ];
            }
        }

        return [
            'quantity' => round($quantity, 3),
            'value' => round($value, 2),
            'lines' => $lines,
        ];
    }

    /**
     * Apply a signed stock movement and record the ledger entry.
     */
    public function move(
        int $branchId,
        int $productId,
        ?int $variantId,
        float $quantity,
        string $type,
        ?string $reason,
        ?string $reference,
        ?int $batchId,
        ?int $userId,
        ?string $vault = 'pos_sale',
        bool $recordTransaction = true,
    ): InventoryTransaction {
        $this->assertStockTracked($productId);

        return DB::transaction(function () use ($branchId, $productId, $variantId, $quantity, $type, $reason, $reference, $batchId, $userId, $vault, $recordTransaction) {
            $balance = $this->balance($branchId, $productId, $variantId, true);

            // For vault transfers, also check StockBatch availability
            $availableStock = 0.0;
            if (str_contains($type, 'vault')) {
                $batch = StockBatch::where('branch_id', $branchId)
                    ->where('product_id', $productId)
                    ->first();
                if ($batch) {
                    $availableStock = (float) $batch->quantity_available;
                }
            } elseif ($quantity < 0) {
                // Original behavior: only check InventoryBalance for non-vault operations
                $availableStock = (float) $balance->quantity;
            }

            if ($quantity < 0 && round($availableStock + $quantity, 3) < -0.0001) {
                throw new ApiException('insufficient_stock', 'Insufficient stock for this operation.', 422);
            }

            $previousQuantity = round((float) $balance->quantity, 3);
            $balance->quantity = round((float) $balance->quantity + $quantity, 3);
            $balance->save();

            $attributes = [
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'vault' => $vault,
                'product_id' => $productId,
                'variant_id' => $variantId,
                'batch_id' => $batchId,
                'type' => $type,
                'quantity' => $quantity,
                'reason' => $reason,
                'reference' => $reference,
                'happened_at' => now(),
                'created_by' => $userId,
            ];
            $transaction = $recordTransaction
                ? InventoryTransaction::create($attributes)
                : new InventoryTransaction($attributes);

            $this->notifyLowStock($balance, $previousQuantity);

            return $transaction;
        });
    }

    /**
     * Receive stock into a (possibly new) batch.
     */
    public function receive(
        int $branchId,
        int $productId,
        ?int $variantId,
        float $quantity,
        float $cost,
        ?string $batchNumber,
        ?Carbon $expiry,
        ?int $supplierId,
        ?string $reference,
        ?int $userId,
        string $vault = 'pos_sale',
        ?Carbon $freshness = null,
        ?Carbon $manufacturing = null,
        bool $updateBalance = true,
    ): StockBatch {
        $this->assertStockTracked($productId);
        if ($quantity <= 0) {
            throw new ApiException('validation_error', 'Received quantity must be greater than zero.', 422);
        }

        return DB::transaction(function () use ($branchId, $productId, $variantId, $quantity, $cost, $batchNumber, $expiry, $supplierId, $reference, $userId, $vault, $freshness, $manufacturing, $updateBalance) {
            $batch = StockBatch::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'vault' => $vault,
                'product_id' => $productId,
                'variant_id' => $variantId,
                'supplier_id' => $supplierId,
                'batch_number' => $batchNumber ?: $this->batchNumbers->next(),
                'manufacturing_date' => $manufacturing,
                'expiry_date' => $expiry,
                'freshness_date' => $freshness,
                'quantity_received' => $quantity,
                'quantity_available' => $quantity,
                'cost_price' => $cost,
                'status' => 'available',
            ]);

            if ($updateBalance) {
                $this->move($branchId, $productId, $variantId, $quantity, 'in', 'Goods received', $reference, $batch->id, $userId, $vault);
            } else {
                InventoryTransaction::create([
                    'business_id' => TenantContext::businessId(),
                    'branch_id' => $branchId,
                    'vault' => $vault,
                    'product_id' => $productId,
                    'variant_id' => $variantId,
                    'batch_id' => $batch->id,
                    'type' => 'in',
                    'quantity' => $quantity,
                    'reason' => 'Goods received',
                    'reference' => $reference,
                    'happened_at' => now(),
                    'created_by' => $userId,
                ]);
            }

            return $batch;
        });
    }

    /**
     * Stock increases are only allowed through Purchasing (goods received).
     * Adjustments are reductions that must be approved by a Business Admin
     * before the balance is touched.
     */
    public function adjust(
        int $branchId,
        int $productId,
        ?int $variantId,
        float $quantity,
        ?string $reason,
        int $userId,
        string $vault = 'pos_sale',
        ?int $batchId = null,
    ): StockAdjustment {
        $this->assertStockTracked($productId);
        if ($quantity === 0.0) {
            throw new ApiException('validation_error', 'Adjustment quantity cannot be zero.', 422);
        }

        if ($quantity > 0) {
            throw new ApiException(
                'STOCK_INCREASE_PURCHASING_ONLY',
                'Stock can only be increased through Purchasing (goods received). Use an adjustment to reduce stock.',
                422,
            );
        }

        $vault = VaultService::assertVault($vault);

        return DB::transaction(function () use ($branchId, $productId, $variantId, $quantity, $reason, $userId, $vault, $batchId) {
            if ($batchId !== null) {
                $batch = StockBatch::query()->whereKey($batchId)->firstOrFail();
                if ((int) $batch->branch_id !== $branchId || (int) $batch->product_id !== $productId
                    || $batch->vault !== $vault) {
                    throw new ApiException('INVALID_BATCH', 'The selected batch does not belong to this product and vault.', 422);
                }
            }

            $adjustment = StockAdjustment::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'vault' => $vault,
                'product_id' => $productId,
                'variant_id' => $variantId,
                'batch_id' => $batchId,
                'quantity' => $quantity,
                'reason' => $reason,
                'status' => 'pending',
                'created_by' => $userId,
            ]);

            $this->notifyAdjustmentRequest($adjustment, $userId);

            return $adjustment;
        });
    }

    public function decideAdjustment(StockAdjustment $adjustment, string $decision, int $userId, ?string $notes): StockAdjustment
    {
        if ($adjustment->status !== 'pending') {
            throw new ApiException('invalid_state', 'This adjustment has already been decided.', 422);
        }

        if (! in_array($decision, ['approved', 'rejected'], true)) {
            throw new ApiException('validation_error', 'Invalid decision.', 422);
        }

        return DB::transaction(function () use ($adjustment, $decision, $userId, $notes) {
            $balanceBefore = null;
            $balanceAfter = null;

            if ($decision === 'approved') {
                $vault = $adjustment->vault ?: 'pos_sale';
                $quantity = abs((float) $adjustment->quantity);
                $reference = 'ADJ-'.$adjustment->id;
                $reason = $adjustment->reason ?? 'Stock adjustment';

                $batchQuery = StockBatch::query()
                    ->where('business_id', TenantContext::businessId())
                    ->where('branch_id', (int) $adjustment->branch_id)
                    ->where('vault', $vault)
                    ->where('product_id', (int) $adjustment->product_id)
                    ->where('variant_id', $adjustment->variant_id === null ? null : (int) $adjustment->variant_id)
                    ->where('quantity_available', '>', 0)
                    ->orderByRaw('expiry_date IS NULL, expiry_date asc')
                    ->orderBy('id')
                    ->lockForUpdate();

                if ($adjustment->batch_id !== null) {
                    $batchQuery->whereKey((int) $adjustment->batch_id);
                }

                $batches = $batchQuery->get();
                $balanceBefore = round((float) $batches->sum('quantity_available'), 3);
                if ($balanceBefore + 0.0001 < $quantity) {
                    throw new ApiException(
                        'INSUFFICIENT_VAULT_STOCK',
                        sprintf('Not enough stock in the %s vault to apply this adjustment.', VaultService::VAULTS[$vault]['label'] ?? $vault),
                        422,
                    );
                }

                $remaining = $quantity;
                foreach ($batches as $batch) {
                    if ($remaining <= 0.0001) {
                        break;
                    }
                    $take = round(min((float) $batch->quantity_available, $remaining), 3);
                    if ($take <= 0) {
                        continue;
                    }
                    $batch->quantity_available = round((float) $batch->quantity_available - $take, 3);
                    if ($batch->quantity_available <= 0.0001) {
                        $batch->quantity_available = 0;
                        $batch->status = 'depleted';
                    }
                    $batch->save();

                    InventoryTransaction::create([
                        'business_id' => TenantContext::businessId(),
                        'branch_id' => (int) $adjustment->branch_id,
                        'vault' => $vault,
                        'product_id' => (int) $adjustment->product_id,
                        'variant_id' => $adjustment->variant_id === null ? null : (int) $adjustment->variant_id,
                        'batch_id' => (int) $batch->id,
                        'type' => 'adjustment',
                        'quantity' => -$take,
                        'reason' => $reason,
                        'reference' => $reference,
                        'happened_at' => now(),
                        'created_by' => $userId,
                    ]);
                    $remaining = round($remaining - $take, 3);
                }

                // Only the POS/SALE vault contributes to the branch-level balance.
                if ($vault === 'pos_sale') {
                    $this->move(
                        (int) $adjustment->branch_id,
                        (int) $adjustment->product_id,
                        $adjustment->variant_id === null ? null : (int) $adjustment->variant_id,
                        -$quantity,
                        'adjustment',
                        $reason,
                        $reference,
                        $adjustment->batch_id === null ? null : (int) $adjustment->batch_id,
                        $userId,
                        'pos_sale',
                        false,
                    );
                }

                $balanceAfter = round($balanceBefore - $quantity, 3);
            }

            $adjustment->forceFill([
                'status' => $decision,
                'decided_by' => $userId,
                'decided_at' => now(),
                'balance_before' => $balanceBefore,
                'balance_after' => $balanceAfter,
                'decision_notes' => $notes,
            ])->save();

            $this->notifyAdjustmentDecision($adjustment, $userId, $decision);

            return $adjustment;
        });
    }

    /**
     * Notify every active Business Admin (plus Super Admins) in the business
     * that a reduction is awaiting their approval.
     */
    private function notifyAdjustmentRequest(StockAdjustment $adjustment, int $requesterId): void
    {
        $businessId = (int) ($adjustment->business_id ?: TenantContext::businessId());
        $product = Product::query()->find($adjustment->product_id);
        $productName = $product?->name ?? 'Product #'.$adjustment->product_id;

        $admins = User::withoutGlobalScope('tenant-business')
            ->where('business_id', $businessId)
            ->where('is_active', true)
            ->get()
            ->filter(fn (User $user) => $user->isSuperAdmin() || $user->hasRole('Business Admin'))
            ->filter(fn (User $user) => $user->hasBranchAccess((int) $adjustment->branch_id));

        foreach ($admins as $admin) {
            if ((int) $admin->id === $requesterId) {
                continue;
            }

            Notification::notify(
                (int) $admin->id,
                'inventory.adjustment_pending',
                'Pending stock adjustment approval',
                sprintf(
                    '%s requested a reduction of %s units on %s. Review before it takes effect.',
                    User::query()->whereKey($requesterId)->value('name') ?? 'A staff member',
                    rtrim(rtrim(number_format(abs((float) $adjustment->quantity), 3, '.', ''), '0'), '.'),
                    $productName,
                ),
                [
                    'adjustment_id' => (int) $adjustment->id,
                    'product_id' => (int) $adjustment->product_id,
                    'branch_id' => (int) $adjustment->branch_id,
                    'quantity' => (float) $adjustment->quantity,
                ],
                (int) $adjustment->branch_id,
            );
        }
    }

    private function notifyAdjustmentDecision(StockAdjustment $adjustment, int $deciderId, string $decision): void
    {
        $requesterId = (int) $adjustment->created_by;

        if ($requesterId === 0 || $requesterId === $deciderId) {
            return;
        }

        Notification::notify(
            $requesterId,
            'inventory.adjustment_decided',
            $decision === 'approved' ? 'Stock adjustment approved' : 'Stock adjustment rejected',
            sprintf(
                'Your stock adjustment for %s was %s.',
                Product::query()->whereKey($adjustment->product_id)->value('name') ?? 'a product',
                $decision === 'approved' ? 'approved and applied' : 'rejected',
            ),
            [
                'adjustment_id' => (int) $adjustment->id,
                'status' => $decision,
            ],
            (int) $adjustment->branch_id,
        );
    }

    /**
     * Create a branch transfer. Completes immediately when the actor may approve.
     *
     * @param  array<int, array{product_id: int, variant_id?: ?int, quantity: float|int}>  $items
     */
    public function transfer(
        int $sourceBranchId,
        int $destinationBranchId,
        array $items,
        ?string $notes,
        int $userId,
        bool $canApprove,
    ): StockTransfer {
        if ($sourceBranchId === $destinationBranchId) {
            throw new ApiException('validation_error', 'Source and destination branches must differ.', 422);
        }

        if ($items === []) {
            throw new ApiException('validation_error', 'A transfer needs at least one item.', 422);
        }

        return DB::transaction(function () use ($sourceBranchId, $destinationBranchId, $items, $notes, $userId, $canApprove) {
            $status = $canApprove ? 'completed' : 'requested';

            $transfer = StockTransfer::create([
                'business_id' => TenantContext::businessId(),
                'source_branch_id' => $sourceBranchId,
                'destination_branch_id' => $destinationBranchId,
                'reference' => 'TRF-'.now()->format('ymd').'-'.strtoupper(substr(bin2hex(random_bytes(3)), 0, 6)),
                'status' => $status,
                'notes' => $notes,
                'created_by' => $userId,
                'processed_at' => $canApprove ? now() : null,
            ]);

            foreach ($items as $item) {
                $variantId = isset($item['variant_id']) && $item['variant_id'] !== null ? (int) $item['variant_id'] : null;
                $quantity = (float) $item['quantity'];

                if ($quantity <= 0) {
                    throw new ApiException('validation_error', 'Transfer quantities must be greater than zero.', 422);
                }

                $transfer->items()->create([
                    'product_id' => (int) $item['product_id'],
                    'variant_id' => $variantId,
                    'quantity' => $quantity,
                ]);

                if ($canApprove) {
                    $available = (float) $this->balance($sourceBranchId, (int) $item['product_id'], $variantId)->quantity;
                    if ($available < $quantity) {
                        throw new ApiException('insufficient_stock', 'Not enough stock at the source branch for one of the items.', 422);
                    }

                    $this->move($sourceBranchId, (int) $item['product_id'], $variantId, -$quantity, 'transfer_out', 'Branch transfer', $transfer->reference, null, $userId);
                    $this->move($destinationBranchId, (int) $item['product_id'], $variantId, $quantity, 'transfer_in', 'Branch transfer', $transfer->reference, null, $userId);
                }
            }

            return $transfer;
        });
    }

    /**
     * Consume stock FEFO (earliest expiry first, expired batches excluded) and
     * return the weighted cost of the units consumed.
     */
    public function consumeFefo(
        int $branchId,
        int $productId,
        ?int $variantId,
        float $quantity,
        string $type,
        ?string $reference,
        ?int $userId,
    ): float {
        $this->assertStockTracked($productId);
        if ($quantity <= 0) {
            return 0.0;
        }

        return DB::transaction(function () use ($branchId, $productId, $variantId, $quantity, $type, $reference, $userId) {
            $remaining = $quantity;
            $cost = 0.0;

            $batches = StockBatch::query()
                ->where('branch_id', $branchId)
                ->where('vault', 'pos_sale')
                ->where('product_id', $productId)
                ->where('variant_id', $variantId)
                ->where('quantity_available', '>', 0)
                ->where(fn ($q) => $q->whereNull('expiry_date')->orWhereDate('expiry_date', '>=', now()->toDateString()))
                ->orderByRaw('expiry_date IS NULL, expiry_date asc')
                ->orderBy('id')
                ->lockForUpdate()
                ->get();

            $available = (float) $batches->sum('quantity_available');
            if ($available + 0.0001 < $quantity) {
                throw new ApiException(
                    'INSUFFICIENT_POS_VAULT_STOCK',
                    sprintf('Only %s units are available in the POS/SALE vault. Initiate a transfer from the Store vault first.', rtrim(rtrim(number_format($available, 3, '.', ''), '0'), '.')),
                    422,
                );
            }

            foreach ($batches as $batch) {
                if ($remaining <= 0) {
                    break;
                }

                $take = min((float) $batch->quantity_available, $remaining);
                if ($take <= 0) {
                    continue;
                }

                $batch->quantity_available = round((float) $batch->quantity_available - $take, 3);
                if ($batch->quantity_available <= 0) {
                    $batch->status = 'depleted';
                }
                $batch->save();

                $cost += $take * (float) $batch->cost_price;
                $remaining -= $take;
            }

            $this->move($branchId, $productId, $variantId, -$quantity, $type, 'Stock out', $reference, null, $userId, 'pos_sale');

            return round($cost, 2);
        });
    }

    /** Services are billed without stock; block any inventory movement on them. */
    private function assertStockTracked(int $productId): void
    {
        $product = Product::query()->whereKey($productId)->first(['id', 'type']);
        if ($product !== null && $product->isService()) {
            throw new ApiException(
                'SERVICE_NOT_STOCK_TRACKED',
                'Services do not track inventory and cannot be received, adjusted or transferred.',
                422,
            );
        }
    }
}
