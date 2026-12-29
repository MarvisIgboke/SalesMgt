<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\InventoryTransaction;
use App\Models\Notification;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\User;
use App\Models\VaultTransfer;
use App\Models\VaultTransferItem;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class VaultService
{
    public const VAULTS = [
        'pos_sale' => [
            'key' => 'pos_sale',
            'label' => 'POS / SALE Vault',
            'owner' => 'Sales Rep',
            'color' => 'hsl(var(--primary))',
        ],
        'store' => [
            'key' => 'store',
            'label' => 'Store Vault',
            'owner' => 'Store Staff',
            'color' => 'hsl(var(--success))',
        ],
        'expired_damaged' => [
            'key' => 'expired_damaged',
            'label' => 'Expired / Damaged / Others Vault',
            'owner' => 'Branch Manager',
            'color' => 'hsl(var(--warning))',
        ],
    ];

    public function __construct(
        private readonly InventoryService $inventory,
        private readonly BatchNumberGenerator $batchNumbers,
    ) {
    }

    public static function assertVault(string $vault): string
    {
        if (! array_key_exists($vault, self::VAULTS)) {
            throw new ApiException('INVALID_VAULT', 'Select a valid vault.', 422);
        }

        return $vault;
    }

    /** @return array<string, mixed> */
    public function dashboard(array $filters = [], ?int $branchId = null): array
    {
        $businessId = TenantContext::businessId();
        $to = isset($filters['to']) && $filters['to'] !== '' ? Carbon::parse($filters['to'])->endOfDay() : now()->endOfDay();
        $from = isset($filters['from']) && $filters['from'] !== ''
            ? Carbon::parse($filters['from'])->startOfDay()
            : $to->copy()->subMonths(5)->startOfMonth();

        $batches = StockBatch::query()
            ->with(['product:id,name,sku,cost_price,requires_expiry,freshness_days', 'variant:id,name,cost_price'])
            ->where('business_id', $businessId)
            ->when($branchId !== null, fn (Builder $q) => $q->where('branch_id', $branchId))
            ->whereIn('vault', array_keys(self::VAULTS))
            ->orderBy('expiry_date')
            ->orderBy('id')
            ->get();

        $transactions = InventoryTransaction::query()
            ->with(['batch:id,cost_price', 'product:id,cost_price'])
            ->where('business_id', $businessId)
            ->when($branchId !== null, fn (Builder $q) => $q->where('branch_id', $branchId))
            ->whereIn('vault', array_keys(self::VAULTS))
            ->whereBetween('happened_at', [$from, $to])
            ->orderBy('happened_at')
            ->get();

        $stats = [];
        $performance = [];
        $vaultLists = [];
        $allByProduct = [];

        foreach (self::VAULTS as $key => $meta) {
            $vaultBatches = $batches->where('vault', $key)->values();
            $stats[$key] = $this->emptyStats($meta);
            $performance[$key] = [
                'vault' => $key,
                'label' => $meta['label'],
                'in_qty' => 0.0,
                'in_amount' => 0.0,
                'out_qty' => 0.0,
                'out_amount' => 0.0,
                'net_qty' => 0.0,
                'transactions' => 0,
                'turnover' => 0.0,
                'expiry_risk_pct' => 0.0,
            ];
            $rows = [];

            foreach ($vaultBatches as $batch) {
                $qty = round((float) $batch->quantity_available, 3);
                $cost = (float) ($batch->cost_price ?: ($batch->variant?->cost_price ?? $batch->product?->cost_price ?? 0));
                $amount = round($qty * $cost, 2);
                $expiryState = $this->expiryState($batch);

                if ($qty > 0) {
                    $stats[$key]['quantity'] = round($stats[$key]['quantity'] + $qty, 3);
                    $stats[$key]['amount'] = round($stats[$key]['amount'] + $amount, 2);
                    $stats[$key]['products'][(int) $batch->product_id] = true;
                    $stats[$key]['batches'] += 1;
                    if ($expiryState === 'expiring') {
                        $stats[$key]['expiring_batches'] += 1;
                        $stats[$key]['expiring_qty'] = round($stats[$key]['expiring_qty'] + $qty, 3);
                    } elseif ($expiryState === 'expired') {
                        $stats[$key]['expired_batches'] += 1;
                        $stats[$key]['expired_qty'] = round($stats[$key]['expired_qty'] + $qty, 3);
                    }

                    $groupKey = (int) $batch->product_id.'-'.($batch->variant_id ?? 0);
                    if (! isset($allByProduct[$groupKey])) {
                        $allByProduct[$groupKey] = [
                            'product_id' => (int) $batch->product_id,
                            'product_name' => $batch->product?->name ?? 'Product',
                            'sku' => $batch->product?->sku ?? '',
                            'variant_id' => $batch->variant_id === null ? null : (int) $batch->variant_id,
                            'variant_name' => $batch->variant?->name ?? null,
                            'quantity' => 0.0,
                            'amount' => 0.0,
                            'batches' => 0,
                            'low_stock_threshold' => $batch->product?->low_stock_threshold === null
                                ? null
                                : (float) $batch->product->low_stock_threshold,
                            'by_vault' => [
                                'pos_sale' => 0.0,
                                'store' => 0.0,
                                'expired_damaged' => 0.0,
                            ],
                        ];
                    }
                    $allByProduct[$groupKey]['quantity'] = round($allByProduct[$groupKey]['quantity'] + $qty, 3);
                    $allByProduct[$groupKey]['amount'] = round($allByProduct[$groupKey]['amount'] + $amount, 2);
                    $allByProduct[$groupKey]['batches'] += 1;
                    $allByProduct[$groupKey]['by_vault'][$key] = round($allByProduct[$groupKey]['by_vault'][$key] + $qty, 3);
                }

                $rows[] = [
                    'batch_id' => (int) $batch->id,
                    'vault' => $key,
                    'product_id' => (int) $batch->product_id,
                    'product_name' => $batch->product?->name ?? 'Product',
                    'sku' => $batch->product?->sku ?? '',
                    'variant_id' => $batch->variant_id === null ? null : (int) $batch->variant_id,
                    'variant_name' => $batch->variant?->name ?? null,
                    'batch_number' => $batch->batch_number,
                    'expiry_date' => $batch->expiry_date?->toDateString(),
                    'freshness_date' => $batch->freshness_date?->toDateString(),
                    'expiry_status' => $expiryState,
                    'quantity' => $qty,
                    'cost_price' => round($cost, 2),
                    'amount' => $amount,
                    'branch_id' => (int) $batch->branch_id,
                ];
            }

            $vaultLists[$key] = $rows;
            $stats[$key]['product_count'] = count($stats[$key]['products']);
            unset($stats[$key]['products']);
        }

        foreach ($transactions as $tx) {
            $vault = $tx->vault;
            if ($vault === null || ! isset($performance[$vault])) {
                continue;
            }
            $qty = (float) $tx->quantity;
            $cost = (float) ($tx->batch?->cost_price ?? $tx->product?->cost_price ?? 0);
            $amount = round(abs($qty) * $cost, 2);
            $performance[$vault]['transactions'] += 1;
            $performance[$vault]['net_qty'] = round($performance[$vault]['net_qty'] + $qty, 3);
            if ($qty >= 0) {
                $performance[$vault]['in_qty'] = round($performance[$vault]['in_qty'] + $qty, 3);
                $performance[$vault]['in_amount'] = round($performance[$vault]['in_amount'] + $amount, 2);
            } else {
                $performance[$vault]['out_qty'] = round($performance[$vault]['out_qty'] + abs($qty), 3);
                $performance[$vault]['out_amount'] = round($performance[$vault]['out_amount'] + $amount, 2);
            }
        }

        foreach ($performance as $key => &$row) {
            $currentQty = (float) $stats[$key]['quantity'];
            $denominator = max($currentQty + (float) $row['out_qty'], 1);
            $row['turnover'] = round((float) $row['out_qty'] / $denominator, 3);
            $riskQty = (float) $stats[$key]['expiring_qty'] + (float) $stats[$key]['expired_qty'];
            $row['expiry_risk_pct'] = $currentQty > 0 ? round(($riskQty / $currentQty) * 100, 1) : 0.0;
        }
        unset($row);

        $months = $this->monthsBetween($from, $to);
        $pie = [];
        $barIn = [];
        $barOut = [];
        $line = [];

        foreach (self::VAULTS as $key => $meta) {
            $pie[] = ['label' => $meta['label'], 'value' => (float) $stats[$key]['amount'], 'color' => $meta['color']];
        }

        foreach ($months as $label => $range) {
            $monthTx = $transactions->filter(fn (InventoryTransaction $tx) => $tx->happened_at->between($range['start'], $range['end']));
            $monthIn = round((float) $monthTx->filter(fn (InventoryTransaction $tx) => (float) $tx->quantity >= 0)->sum('quantity'), 3);
            $monthOut = round(abs((float) $monthTx->filter(fn (InventoryTransaction $tx) => (float) $tx->quantity < 0)->sum('quantity')), 3);

            $barIn[] = ['label' => $label, 'value' => $monthIn, 'color' => 'hsl(var(--success))'];
            $barOut[] = ['label' => $label, 'value' => $monthOut, 'color' => 'hsl(var(--destructive))'];
            $line[] = ['label' => $label, 'value' => round($monthIn - $monthOut, 3)];
        }

        $pending = $this->pendingTransfers($branchId);

        return [
            'vaults' => array_values(self::VAULTS),
            'stats' => $stats,
            'performance' => array_values($performance),
            'pending_transfers' => $pending,
            'charts' => [
                'value_share' => $pie,
                'monthly_in' => $barIn,
                'monthly_out' => $barOut,
                'net_movement' => $line,
            ],
            'vault_lists' => $vaultLists,
            'all_products' => array_values($allByProduct),
            'filters' => [
                'from' => $from->toDateString(),
                'to' => $to->toDateString(),
                'branch_id' => $branchId,
            ],
            'totals' => [
                'quantity' => round(array_sum(array_column($stats, 'quantity')), 3),
                'amount' => round(array_sum(array_column($stats, 'amount')), 2),
                'product_count' => count($allByProduct),
                'pending_transfers' => count($pending),
            ],
        ];
    }

    /** @return array<int, array<string, mixed>> */
    public function pendingTransfers(?int $branchId = null): array
    {
        return VaultTransfer::query()
            ->with(['branch', 'requester', 'items.product', 'items.variant', 'items.batch'])
            ->where('business_id', TenantContext::businessId())
            ->when($branchId !== null, fn (Builder $q) => $q->where('branch_id', $branchId))
            ->where('status', 'pending')
            ->orderBy('id')
            ->limit(50)
            ->get()
            ->map(fn (VaultTransfer $transfer) => $this->presentTransfer($transfer))
            ->all();
    }

    /** @return LengthAwarePaginator<VaultTransfer> */
    public function transfers(array $filters = [], int $perPage = 15): LengthAwarePaginator
    {
        return VaultTransfer::query()
            ->with(['branch', 'requester', 'approver', 'items.product', 'items.variant', 'items.batch'])
            ->where('business_id', TenantContext::businessId())
            ->when(! empty($filters['branch_id']), fn (Builder $q) => $q->where('branch_id', (int) $filters['branch_id']))
            ->when(! empty($filters['status']), fn (Builder $q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['from']), fn (Builder $q) => $q->whereDate('created_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn (Builder $q) => $q->whereDate('created_at', '<=', $filters['to']))
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function requestTransfer(User $user, array $data): VaultTransfer
    {
        $fromVault = self::assertVault((string) ($data['from_vault'] ?? ''));
        $toVault = self::assertVault((string) ($data['to_vault'] ?? ''));
        if ($fromVault === $toVault) {
            throw new ApiException('SAME_VAULT', 'Source and destination vaults must differ.', 422);
        }

        $branchId = (int) ($data['branch_id'] ?? ($user->branch_ids[0] ?? 0));
        if ($branchId <= 0) {
            throw new ApiException('BRANCH_REQUIRED', 'Select a branch for this transfer.', 422);
        }
        Branch::query()->findOrFail($branchId);

        $reason = trim((string) ($data['reason'] ?? ''));
        if (($fromVault === 'expired_damaged' || $toVault === 'expired_damaged') && $reason === '') {
            throw new ApiException('REASON_REQUIRED', 'Provide a reason when moving stock to or from the Expired/Damaged/Others vault.', 422);
        }

        $items = $data['items'] ?? [];
        if ($items === []) {
            throw new ApiException('NO_ITEMS', 'Add at least one product to transfer.', 422);
        }

        return DB::transaction(function () use ($user, $fromVault, $toVault, $branchId, $reason, $data, $items) {
            $transfer = VaultTransfer::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'reference' => ReferenceGenerator::make('VTR'),
                'from_vault' => $fromVault,
                'to_vault' => $toVault,
                'status' => 'pending',
                'reason' => $reason !== '' ? $reason : null,
                'notes' => $data['notes'] ?? null,
                'requested_by' => $user->id,
            ]);

            foreach ($items as $item) {
                $productId = (int) ($item['product_id'] ?? 0);
                $variantId = isset($item['variant_id']) && $item['variant_id'] !== null ? (int) $item['variant_id'] : null;
                $quantity = round((float) ($item['quantity'] ?? 0), 3);
                if ($productId <= 0 || $quantity <= 0) {
                    throw new ApiException('INVALID_QUANTITY', 'Transfer quantities must be greater than zero.', 422);
                }
                Product::query()->findOrFail($productId);

                $batchQuery = StockBatch::query()
                    ->where('business_id', TenantContext::businessId())
                    ->where('branch_id', $branchId)
                    ->where('vault', $fromVault)
                    ->where('product_id', $productId)
                    ->where('variant_id', $variantId)
                    ->where('quantity_available', '>', 0)
                    ->orderByRaw('expiry_date IS NULL, expiry_date asc')
                    ->orderBy('id');

                if (! empty($item['batch_id'])) {
                    $batchQuery->whereKey((int) $item['batch_id']);
                }

                $sourceBatches = $batchQuery->get();
                $remaining = $quantity;
                foreach ($sourceBatches as $batch) {
                    if ($remaining <= 0.0001) {
                        break;
                    }
                    $take = round(min((float) $batch->quantity_available, $remaining), 3);
                    if ($take <= 0) {
                        continue;
                    }

                    VaultTransferItem::create([
                        'business_id' => TenantContext::businessId(),
                        'vault_transfer_id' => $transfer->id,
                        'product_id' => $productId,
                        'variant_id' => $variantId,
                        'batch_id' => (int) $batch->id,
                        'quantity' => $take,
                    ]);
                    $remaining = round($remaining - $take, 3);
                }

                if ($remaining > 0.0001) {
                    throw new ApiException(
                        'INSUFFICIENT_VAULT_STOCK',
                        sprintf('Not enough stock in the %s vault for this product.', self::VAULTS[$fromVault]['label']),
                        422,
                    );
                }
            }

            AuditLog::record('vault.transfer_requested', 'vault_transfer', (int) $transfer->id, [
                'reference' => $transfer->reference,
                'from' => $fromVault,
                'to' => $toVault,
            ]);

            $this->notifyApprovers(
                'vault.transfer_pending',
                'Vault transfer request pending',
                sprintf('%s requested a transfer from %s to %s (%s).', $user->name, self::VAULTS[$fromVault]['label'], self::VAULTS[$toVault]['label'], $transfer->reference),
                ['vault_transfer_id' => $transfer->id],
                $user->id,
            );

            return $transfer->load(['branch', 'requester', 'items.product', 'items.variant', 'items.batch']);
        });
    }

    public function decideTransfer(User $user, VaultTransfer $transfer, string $decision, ?string $notes = null): VaultTransfer
    {
        if ($transfer->status !== 'pending') {
            throw new ApiException('TRANSFER_NOT_PENDING', 'Only a pending transfer can be decided.', 422);
        }
        if (! in_array($decision, ['approved', 'rejected'], true)) {
            throw new ApiException('INVALID_DECISION', 'Choose approve or reject.', 422);
        }

        return DB::transaction(function () use ($user, $transfer, $decision, $notes) {
            $transfer = VaultTransfer::query()->with('items')->whereKey($transfer->id)->lockForUpdate()->firstOrFail();
            if ($transfer->status !== 'pending') {
                throw new ApiException('TRANSFER_NOT_PENDING', 'Only a pending transfer can be decided.', 422);
            }

            if ($decision === 'approved') {
                foreach ($transfer->items as $item) {
                    $quantity = round((float) $item->quantity, 3);
                    if ($quantity <= 0) {
                        continue;
                    }

                    $source = StockBatch::query()->whereKey((int) $item->batch_id)->lockForUpdate()->first();
                    if ($source === null
                        || $source->vault !== $transfer->from_vault
                        || (int) $source->branch_id !== (int) $transfer->branch_id
                        || (int) $source->product_id !== (int) $item->product_id
                        || (int) $source->variant_id !== (int) $item->variant_id
                        || (float) $source->quantity_available + 0.0001 < $quantity) {
                        throw new ApiException('INSUFFICIENT_VAULT_STOCK', 'Source batch stock changed before approval. Reject and recreate the request.', 409);
                    }

                    $source->quantity_available = round((float) $source->quantity_available - $quantity, 3);
                    if ($source->quantity_available <= 0.0001) {
                        $source->quantity_available = 0;
                        $source->status = 'depleted';
                    }
                    $source->save();

                    $cost = (float) $source->cost_price;
                    $destination = $this->destinationBatch($transfer, $item, $cost, $source, $quantity);

                    InventoryTransaction::create([
                        'business_id' => $transfer->business_id,
                        'branch_id' => $transfer->branch_id,
                        'vault' => $transfer->from_vault,
                        'product_id' => $item->product_id,
                        'variant_id' => $item->variant_id,
                        'batch_id' => (int) $source->id,
                        'type' => 'vault_transfer_out',
                        'quantity' => -$quantity,
                        'reason' => $transfer->reason ?: 'Vault transfer',
                        'reference' => $transfer->reference,
                        'happened_at' => now(),
                        'created_by' => $user->id,
                    ]);

                    InventoryTransaction::create([
                        'business_id' => $transfer->business_id,
                        'branch_id' => $transfer->branch_id,
                        'vault' => $transfer->to_vault,
                        'product_id' => $item->product_id,
                        'variant_id' => $item->variant_id,
                        'batch_id' => (int) $destination->id,
                        'type' => 'vault_transfer_in',
                        'quantity' => $quantity,
                        'reason' => $transfer->reason ?: 'Vault transfer',
                        'reference' => $transfer->reference,
                        'happened_at' => now(),
                        'created_by' => $user->id,
                    ]);

                    // Keep the branch POS/SALE InventoryBalance in sync with vault stock.
                    $inventory = app(\App\Services\InventoryService::class);
                    if ($transfer->from_vault === 'pos_sale') {
                        $inventory->move((int) $transfer->branch_id, (int) $item->product_id, $item->variant_id === null ? null : (int) $item->variant_id,
                            -$quantity, 'vault_transfer_out', $transfer->reason, $transfer->reference, (int) $source->id, $user->id, 'pos_sale', false);
                    }
                    if ($transfer->to_vault === 'pos_sale') {
                        $inventory->move((int) $transfer->branch_id, (int) $item->product_id, $item->variant_id === null ? null : (int) $item->variant_id,
                            $quantity, 'vault_transfer_in', $transfer->reason, $transfer->reference, (int) $destination->id, $user->id, 'pos_sale', false);
                    }
                }
            }

            $transfer->forceFill([
                'status' => $decision,
                'approved_by' => $user->id,
                'decided_at' => now(),
                'rejection_reason' => $decision === 'rejected' ? $notes : null,
                'notes' => $notes !== null && $notes !== '' ? trim(($transfer->notes ?? '').' [Decision: '.$notes.']') : $transfer->notes,
            ])->save();

            AuditLog::record('vault.transfer_decided', 'vault_transfer', (int) $transfer->id, [
                'reference' => $transfer->reference,
                'decision' => $decision,
            ]);

            if ($transfer->requested_by !== null) {
                Notification::notify(
                    (int) $transfer->requested_by,
                    'vault.transfer_decided',
                    'Vault transfer '.($decision === 'approved' ? 'approved' : 'rejected'),
                    sprintf('Your transfer %s was %s.', $transfer->reference, $decision),
                    ['vault_transfer_id' => $transfer->id],
                    (int) $transfer->branch_id,
                );
            }

            return $transfer->fresh(['branch', 'requester', 'approver', 'items.product', 'items.variant', 'items.batch']);
        });
    }

    /** Legacy central-store issue: move stock from the Store vault into POS/SALE in one approved step. */
    public function issueStoreToPos(int $branchId, int $productId, ?int $variantId, float $quantity, string $reference, int $userId): void
    {
        $remaining = round($quantity, 3);
        $batches = StockBatch::query()
            ->where('business_id', TenantContext::businessId())
            ->where('branch_id', $branchId)
            ->where('vault', 'store')
            ->where('product_id', $productId)
            ->where('variant_id', $variantId)
            ->where('quantity_available', '>', 0)
            ->where(fn ($q) => $q->whereNull('expiry_date')->orWhereDate('expiry_date', '>=', now()->toDateString()))
            ->orderByRaw('expiry_date IS NULL, expiry_date asc')
            ->orderBy('id')
            ->lockForUpdate()
            ->get();

        foreach ($batches as $batch) {
            if ($remaining <= 0.0001) {
                break;
            }
            $take = round(min((float) $batch->quantity_available, $remaining), 3);
            $batch->quantity_available = round((float) $batch->quantity_available - $take, 3);
            if ($batch->quantity_available <= 0.0001) {
                $batch->quantity_available = 0;
                $batch->status = 'depleted';
            }
            $batch->save();

            $destination = $this->destinationBatch(
                new VaultTransfer(['to_vault' => 'pos_sale', 'branch_id' => $branchId]),
                (object) ['product_id' => $productId, 'variant_id' => $variantId],
                (float) $batch->cost_price,
                $batch,
                $take,
            );

            InventoryTransaction::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'vault' => 'store',
                'product_id' => $productId,
                'variant_id' => $variantId,
                'batch_id' => (int) $batch->id,
                'type' => 'vault_transfer_out',
                'quantity' => -$take,
                'reason' => 'Store issue '.$reference,
                'reference' => $reference,
                'happened_at' => now(),
                'created_by' => $userId,
            ]);

            InventoryTransaction::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'vault' => 'pos_sale',
                'product_id' => $productId,
                'variant_id' => $variantId,
                'batch_id' => (int) $destination->id,
                'type' => 'vault_transfer_in',
                'quantity' => $take,
                'reason' => 'Store issue '.$reference,
                'reference' => $reference,
                'happened_at' => now(),
                'created_by' => $userId,
            ]);

            $remaining = round($remaining - $take, 3);
        }

        if ($remaining > 0.0001) {
            throw new ApiException('INSUFFICIENT_VAULT_STOCK', 'Not enough stock in the Store vault to issue this request.', 422);
        }
    }

    /** @return array<string, mixed> */
    public function presentTransfer(VaultTransfer $transfer): array
    {
        return [
            'id' => (int) $transfer->id,
            'reference' => $transfer->reference,
            'branch_id' => (int) $transfer->branch_id,
            'branch_name' => $transfer->branch?->name,
            'from_vault' => $transfer->from_vault,
            'from_label' => self::VAULTS[$transfer->from_vault]['label'] ?? $transfer->from_vault,
            'to_vault' => $transfer->to_vault,
            'to_label' => self::VAULTS[$transfer->to_vault]['label'] ?? $transfer->to_vault,
            'status' => $transfer->status,
            'reason' => $transfer->reason,
            'notes' => $transfer->notes,
            'rejection_reason' => $transfer->rejection_reason,
            'requested_by' => $transfer->requested_by,
            'requested_by_name' => $transfer->requester?->name,
            'approved_by_name' => $transfer->approver?->name,
            'created_at' => $transfer->created_at?->toIso8601String(),
            'decided_at' => $transfer->decided_at?->toIso8601String(),
            'items' => $transfer->items->map(fn (VaultTransferItem $item) => [
                'id' => (int) $item->id,
                'product_id' => (int) $item->product_id,
                'product_name' => $item->product?->name,
                'variant_id' => $item->variant_id === null ? null : (int) $item->variant_id,
                'variant_name' => $item->variant?->name,
                'batch_id' => $item->batch_id === null ? null : (int) $item->batch_id,
                'batch_number' => $item->batch?->batch_number,
                'quantity' => round((float) $item->quantity, 3),
            ])->all(),
        ];
    }

    private function destinationBatch(VaultTransfer $transfer, object $item, float $cost, ?StockBatch $template = null, float $quantity = 0): StockBatch
    {
        $batchNumber = $template?->batch_number ?? $this->batchNumbers->next();
        $query = StockBatch::query()
            ->where('business_id', TenantContext::businessId())
            ->where('branch_id', (int) $transfer->branch_id)
            ->where('vault', $transfer->to_vault)
            ->where('product_id', (int) $item->product_id)
            ->where('variant_id', $item->variant_id === null ? null : (int) $item->variant_id)
            ->where('batch_number', $batchNumber);

        if ($template !== null) {
            $template->expiry_date === null
                ? $query->whereNull('expiry_date')
                : $query->whereDate('expiry_date', $template->expiry_date->toDateString());
            $template->freshness_date === null
                ? $query->whereNull('freshness_date')
                : $query->whereDate('freshness_date', $template->freshness_date->toDateString());
        }

        $existing = $query->lockForUpdate()->first();
        if ($existing !== null) {
            $oldQty = (float) $existing->quantity_available;
            $oldValue = $oldQty * (float) $existing->cost_price;
            $newQty = round($oldQty + $quantity, 3);
            $existing->quantity_received = round((float) $existing->quantity_received + $quantity, 3);
            $existing->quantity_available = $newQty;
            $existing->cost_price = $newQty > 0 ? round(($oldValue + $quantity * $cost) / $newQty, 2) : $cost;
            $existing->status = 'available';
            $existing->save();

            return $existing;
        }

        return StockBatch::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => (int) $transfer->branch_id,
            'vault' => $transfer->to_vault,
            'product_id' => (int) $item->product_id,
            'variant_id' => $item->variant_id === null ? null : (int) $item->variant_id,
            'batch_number' => $batchNumber,
            'manufacturing_date' => $template?->manufacturing_date,
            'expiry_date' => $template?->expiry_date,
            'freshness_date' => $template?->freshness_date,
            'quantity_received' => $quantity,
            'quantity_available' => $quantity,
            'cost_price' => $cost,
            'status' => 'available',
        ]);
    }

    /** @param array<string, float|int> $source */
    private function emptyStats(array $source): array
    {
        return [
            'vault' => $source['key'],
            'label' => $source['label'],
            'owner' => $source['owner'],
            'color' => $source['color'],
            'quantity' => 0.0,
            'amount' => 0.0,
            'products' => [],
            'product_count' => 0,
            'batches' => 0,
            'expiring_batches' => 0,
            'expiring_qty' => 0.0,
            'expired_batches' => 0,
            'expired_qty' => 0.0,
        ];
    }

    private function expiryState(StockBatch $batch): string
    {
        $today = now()->startOfDay();
        $dates = array_filter([$batch->expiry_date, $batch->freshness_date]);
        if ($dates === []) {
            return 'healthy';
        }

        $soonest = collect($dates)->min(fn ($date) => $date->startOfDay());
        $days = (int) $today->diffInDays($soonest, false);

        return match (true) {
            $days < 0 => 'expired',
            $days <= 30 => 'expiring',
            default => 'healthy',
        };
    }

    /** @return array<string, array{start: Carbon, end: Carbon}> */
    private function monthsBetween(Carbon $from, Carbon $to): array
    {
        $months = [];
        $cursor = $from->copy()->startOfMonth();
        $end = $to->copy()->startOfMonth();
        while ($cursor <= $end) {
            $months[$cursor->format('M Y')] = [
                'start' => $cursor->copy()->startOfMonth(),
                'end' => $cursor->copy()->endOfMonth(),
            ];
            $cursor->addMonth();
        }

        return $months;
    }

    private function notifyApprovers(string $type, string $title, string $body, array $data, int $excludeUserId): void
    {
        User::query()->where('is_active', true)->where('business_id', \App\Support\TenantContext::businessId())->whereKeyNot($excludeUserId)->get()
            ->filter(fn (User $user) => $user->can('vault.approve'))
            ->each(fn (User $user) => Notification::notify((int) $user->id, $type, $title, $body, $data));
    }
}
