<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Department;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SaleSession;
use App\Models\SaleSessionStockCount;
use App\Models\Shift;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Physical stock confirmation for sale sessions. Counts are evidence only:
 * they never write inventory balances or stock movements.
 */
class StockConfirmationService
{
    private const MAX_LINES = 500;

    public function __construct(private readonly InventoryService $inventory)
    {
    }

    public function template(User $user, ?int $shiftId, string $phase, ?SaleSession $session = null): array
    {
        $shift = $this->resolveShift($user, $shiftId, $session);
        $branchId = (int) $shift->branch_id;
        $departmentId = $this->departmentScope($user);

        $departmentName = $departmentId === null
            ? null
            : Department::query()->where('id', $departmentId)->value('name');

        $rows = $this->rows($branchId, $departmentId, $session, $phase);
        $totals = $this->totals($rows);

        return [
            'shift_id' => (int) $shift->id,
            'shift_reference' => $shift->reference,
            'sale_session_id' => $session?->id,
            'branch_id' => $branchId,
            'branch_name' => $shift->branch?->name ?? '',
            'department_id' => $departmentId,
            'department_name' => $departmentName,
            'phase' => $phase,
            'required' => ShiftService::stockConfirmationRequired(),
            'lines' => $rows,
            'totals' => $totals,
            'snapshot_at' => now()->toIso8601String(),
        ];
    }

    /**
     * Validate the rep's counted quantities and persist an immutable count with
     * one line per product/variant in scope. System quantities are recomputed
     * server-side; client-supplied system values are ignored.
     */
    public function record(SaleSession $session, string $phase, User $user, array $payload): SaleSessionStockCount
    {
        if ($phase !== 'open' && $phase !== 'close') {
            throw new ApiException('STOCK_PHASE_INVALID', 'Invalid stock confirmation phase.', 422);
        }

        $linesPayload = $payload['lines'] ?? null;

        if (! is_array($linesPayload) || $linesPayload === []) {
            throw new ApiException(
                'STOCK_CONFIRMATION_REQUIRED',
                'Confirm your physical stock before continuing.',
                422,
            );
        }

        if (count($linesPayload) > self::MAX_LINES) {
            throw new ApiException('STOCK_LINES_LIMIT', 'Too many stock lines were submitted.', 422);
        }

        $branchId = (int) $session->branch_id;
        $departmentId = $this->departmentScope($user);
        $rows = $this->rows($branchId, $departmentId, $session, $phase);

        $allowedKeys = [];

        foreach ($rows as $row) {
            $allowedKeys[$this->lineKey($row['product_id'], $row['variant_id'])] = true;
        }

        $submitted = [];

        foreach ($linesPayload as $line) {
            if (! is_array($line) || ! isset($line['product_id'])) {
                throw new ApiException('STOCK_LINE_INVALID', 'Each stock line must identify a product.', 422);
            }

            $key = $this->lineKey($line['product_id'], $line['variant_id'] ?? null);

            if (isset($submitted[$key])) {
                throw new ApiException('STOCK_LINE_DUPLICATE', 'Each product may only appear once in a stock count.', 422);
            }

            if (! isset($allowedKeys[$key])) {
                throw new ApiException('STOCK_LINE_OUT_OF_SCOPE', 'A submitted product is not in this sale session scope.', 422);
            }

            $submitted[$key] = $line;
        }

        $explicitCount = 0;
        $lineRows = [];

        foreach ($rows as $row) {
            $key = $this->lineKey($row['product_id'], $row['variant_id']);
            $input = $submitted[$key] ?? null;

            // Silently ignore lines from other departments or branches.
            if ($input === null) {
                $countedQty = (float) $row['system_qty'];
                $autoAccepted = true;
                $note = null;
            } else {
                if (array_key_exists('counted_qty', $input) && $input['counted_qty'] !== null && $input['counted_qty'] !== '') {
                    if (! is_numeric($input['counted_qty']) || (float) $input['counted_qty'] < 0) {
                        throw new ApiException('STOCK_QTY_INVALID', 'Counted quantities must be zero or greater.', 422);
                    }

                    $countedQty = round((float) $input['counted_qty'], 3);
                    $autoAccepted = false;
                    $explicitCount++;
                } else {
                    $countedQty = (float) $row['system_qty'];
                    $autoAccepted = true;
                }

                $note = isset($input['note']) ? trim((string) $input['note']) : null;

                if ($note !== null && mb_strlen($note) > 255) {
                    throw new ApiException('STOCK_NOTE_TOO_LONG', 'Stock notes must be 255 characters or fewer.', 422);
                }

                if ($note === '') {
                    $note = null;
                }
            }

            $varianceQty = round($countedQty - (float) $row['system_qty'], 3);
            $countedValue = round($countedQty * (float) $row['unit_cost'], 2);
            $lineRows[] = [
                'business_id' => TenantContext::businessId(),
                'product_id' => $row['product_id'],
                'variant_id' => $row['variant_id'],
                'product_name' => $row['product_name'],
                'sku' => $row['sku'],
                'unit' => $row['unit'],
                'department_id' => $row['department_id'],
                'system_qty' => $row['system_qty'],
                'counted_qty' => $countedQty,
                'variance_qty' => $varianceQty,
                'unit_cost' => $row['unit_cost'],
                'system_value' => $row['system_value'],
                'counted_value' => $countedValue,
                'variance_value' => round($countedValue - (float) $row['system_value'], 2),
                'auto_accepted' => $autoAccepted,
                'note' => $note,
            ];
        }

        if ($explicitCount === 0) {
            throw new ApiException(
                'STOCK_CONFIRMATION_REQUIRED',
                'Confirm at least one physical quantity before continuing.',
                422,
            );
        }

        $totals = $this->totals($lineRows);
        $snapshotAt = isset($payload['snapshot_at']) && $payload['snapshot_at'] !== ''
            ? Carbon::parse((string) $payload['snapshot_at'])
            : null;
        $staleSnapshot = $snapshotAt !== null && $snapshotAt->lt(now()->subMinutes(15));

        $attributes = [
            'business_id' => TenantContext::businessId(),
            'branch_id' => $branchId,
            'sale_session_id' => $session->id,
            'reference' => ReferenceGenerator::make('SST'),
            'phase' => $phase,
            'department_id' => $departmentId,
            'department_name' => $departmentId === null
                ? null
                : Department::query()->where('id', $departmentId)->value('name'),
            'system_qty_total' => $totals['system_qty'],
            'counted_qty_total' => $totals['counted_qty'],
            'variance_qty_total' => $totals['variance_qty'],
            'system_value_total' => $totals['system_value'],
            'counted_value_total' => $totals['counted_value'],
            'variance_value_total' => $totals['variance_value'],
            'line_count' => count($lineRows),
            'discrepancy_count' => $totals['discrepancy_count'],
            'confirmed_by' => $user->id,
            'confirmed_at' => now(),
            'snapshot_at' => $snapshotAt,
            'stale_snapshot' => $staleSnapshot,
            'notes' => isset($payload['notes']) ? mb_substr(trim((string) $payload['notes']), 0, 255) : null,
        ];

        if ($phase === 'close') {
            $openCount = SaleSessionStockCount::query()
                ->where('sale_session_id', $session->id)
                ->where('phase', 'open')
                ->first();

            $soldQty = (float) SaleItem::query()
                ->whereIn('sale_id', Sale::query()
                    ->where('sale_session_id', $session->id)
                    ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
                    ->pluck('id'))
                ->sum('quantity');

            $attributes['expected_closing_qty'] = round(
                (float) ($openCount?->counted_qty_total ?? 0) - $soldQty,
                3,
            );
            $attributes['variance_vs_expected_qty'] = round(
                $totals['counted_qty'] - (float) $attributes['expected_closing_qty'],
                3,
            );
            $attributes['system_drift_qty'] = round(
                $totals['system_qty'] - (float) ($openCount?->system_qty_total ?? 0),
                3,
            );
        }

        $count = SaleSessionStockCount::create($attributes);
        $count->lines()->createMany($lineRows);

        AuditLog::record('sale.stock_confirmed', 'sale_session_stock_count', $count->id, [
            'reference' => $count->reference,
            'phase' => $count->phase,
            'sale_session_id' => $session->id,
            'counted_qty_total' => $count->counted_qty_total,
            'variance_qty_total' => $count->variance_qty_total,
            'variance_value_total' => $count->variance_value_total,
            'discrepancy_count' => $count->discrepancy_count,
            'confirmed_by' => $user->id,
        ]);

        return $count->load(['lines', 'confirmedBy', 'department']);
    }

    /**
     * Turn the flagged discrepancies into ordinary StockAdjustment records.
     * Applied or pending is decided by the existing inventory approval rules.
     *
     * @return array<int, array<string, mixed>>
     */
    public function postAdjustments(SaleSessionStockCount $count, User $user): array
    {
        if ($count->adjustments_posted_at !== null) {
            throw new ApiException('ADJUSTMENTS_ALREADY_POSTED', 'Adjustments have already been posted for this count.', 422);
        }

        $allDiscrepancies = $count->lines()
            ->where('auto_accepted', false)
            ->whereRaw('ABS(variance_qty) >= 0.001')
            ->get();

        // Increases cannot be posted as adjustments: only purchasing may add
        // stock. Those lines stay flagged for investigation/purchasing.
        $skippedIncreases = $allDiscrepancies->filter(fn ($line) => (float) $line->variance_qty > 0)->count();
        $discrepancies = $allDiscrepancies->filter(fn ($line) => (float) $line->variance_qty < 0);

        if ($discrepancies->isEmpty()) {
            throw new ApiException(
                'NO_STOCK_DISCREPANCIES',
                'This count has no reductions to post as adjustments.',
                422,
            );
        }

        $adjustments = DB::transaction(function () use ($count, $discrepancies, $user) {
            $posted = [];

            foreach ($discrepancies as $line) {
                $reason = sprintf(
                    'Stock count variance — %s (%s)%s',
                    $count->reference,
                    $count->phase,
                    $line->note ? ' — '.$line->note : '',
                );

                $adjustment = $this->inventory->adjust(
                    (int) $count->branch_id,
                    (int) $line->product_id,
                    $line->variant_id === null ? null : (int) $line->variant_id,
                    round((float) $line->variance_qty, 3),
                    mb_substr($reason, 0, 255),
                    $user->id,
                );

                $posted[] = [
                    'id' => (int) $adjustment->id,
                    'reference' => 'ADJ-'.$adjustment->id,
                    'product_id' => (int) $line->product_id,
                    'variant_id' => $line->variant_id === null ? null : (int) $line->variant_id,
                    'product_name' => $line->product_name,
                    'quantity' => (float) $adjustment->quantity,
                    'status' => $adjustment->status,
                ];
            }

            $count->forceFill([
                'adjustments_posted_at' => now(),
                'adjustments_posted_by' => $user->id,
                'adjustment_ids' => array_column($posted, 'id'),
            ])->save();

            AuditLog::record('sale.stock_adjustments_posted', 'sale_session_stock_count', $count->id, [
                'reference' => $count->reference,
                'phase' => $count->phase,
                'adjustment_ids' => array_column($posted, 'id'),
                'posted_by' => $user->id,
            ]);

            return $posted;
        });

        return ['adjustments' => $adjustments, 'skipped_increases' => $skippedIncreases];
    }

    public function report(SaleSessionStockCount $count): array
    {
        $count->load(['saleSession.shift', 'branch', 'department', 'confirmedBy', 'lines']);

        $lines = $count->lines->map(fn ($line) => [
            'product_id' => (int) $line->product_id,
            'variant_id' => $line->variant_id === null ? null : (int) $line->variant_id,
            'product_name' => $line->product_name,
            'sku' => $line->sku,
            'unit' => $line->unit,
            'department_id' => $line->department_id === null ? null : (int) $line->department_id,
            'system_qty' => (float) $line->system_qty,
            'counted_qty' => (float) $line->counted_qty,
            'variance_qty' => (float) $line->variance_qty,
            'unit_cost' => (float) $line->unit_cost,
            'system_value' => (float) $line->system_value,
            'counted_value' => (float) $line->counted_value,
            'variance_value' => (float) $line->variance_value,
            'auto_accepted' => (bool) $line->auto_accepted,
            'note' => $line->note,
        ])->values()->all();

        $payload = [
            'id' => (int) $count->id,
            'reference' => $count->reference,
            'phase' => $count->phase,
            'shift_reference' => $count->saleSession?->shift?->reference,
            'sale_session_reference' => $count->saleSession?->reference,
            'branch_id' => (int) $count->branch_id,
            'branch_name' => $count->branch?->name ?? '',
            'department_id' => $count->department_id === null ? null : (int) $count->department_id,
            'department_name' => $count->department_name,
            'confirmed_by_name' => $count->confirmedBy?->name,
            'confirmed_at' => $count->confirmed_at?->toIso8601String(),
            'snapshot_at' => $count->snapshot_at?->toIso8601String(),
            'stale_snapshot' => (bool) $count->stale_snapshot,
            'notes' => $count->notes,
            'adjustments_posted_at' => $count->adjustments_posted_at?->toIso8601String(),
            'adjustments_posted_by_name' => $count->adjustments_posted_by === null
                ? null
                : User::query()->whereKey($count->adjustments_posted_by)->value('name'),
            'adjustment_ids' => $count->adjustment_ids ?? [],
            'totals' => [
                'system_qty' => (float) $count->system_qty_total,
                'counted_qty' => (float) $count->counted_qty_total,
                'variance_qty' => (float) $count->variance_qty_total,
                'system_value' => (float) $count->system_value_total,
                'counted_value' => (float) $count->counted_value_total,
                'variance_value' => (float) $count->variance_value_total,
                'line_count' => (int) $count->line_count,
                'discrepancy_count' => (int) $count->discrepancy_count,
                'expected_closing_qty' => $count->expected_closing_qty === null ? null : (float) $count->expected_closing_qty,
                'variance_vs_expected_qty' => $count->variance_vs_expected_qty === null ? null : (float) $count->variance_vs_expected_qty,
                'system_drift_qty' => $count->system_drift_qty === null ? null : (float) $count->system_drift_qty,
            ],
            'lines' => $lines,
        ];

        $payload['audit_hash'] = hash('sha256', json_encode([
            $count->reference,
            $count->phase,
            $payload['totals'],
            $lines,
        ]));

        return $payload;
    }

    public function present(SaleSessionStockCount $count): array
    {
        return [
            'id' => (int) $count->id,
            'reference' => $count->reference,
            'phase' => $count->phase,
            'department_name' => $count->department_name,
            'system_qty_total' => (float) $count->system_qty_total,
            'counted_qty_total' => (float) $count->counted_qty_total,
            'variance_qty_total' => (float) $count->variance_qty_total,
            'variance_value_total' => (float) $count->variance_value_total,
            'line_count' => (int) $count->line_count,
            'discrepancy_count' => (int) $count->discrepancy_count,
            'expected_closing_qty' => $count->expected_closing_qty === null ? null : (float) $count->expected_closing_qty,
            'variance_vs_expected_qty' => $count->variance_vs_expected_qty === null ? null : (float) $count->variance_vs_expected_qty,
            'system_drift_qty' => $count->system_drift_qty === null ? null : (float) $count->system_drift_qty,
            'confirmed_by_name' => $count->confirmedBy?->name,
            'confirmed_at' => $count->confirmed_at?->toIso8601String(),
            'adjustments_posted_at' => $count->adjustments_posted_at?->toIso8601String(),
            'adjustment_ids' => $count->adjustment_ids ?? [],
            'stale_snapshot' => (bool) $count->stale_snapshot,
        ];
    }

    /**
     * Server-computed rows for the template and for re-validation on submit.
     *
     * @return array<int, array<string, mixed>>
     */
    private function rows(int $branchId, ?int $departmentId, ?SaleSession $session, string $phase): array
    {
        $products = Product::query()
            ->where('business_id', TenantContext::businessId())
            ->where('type', '!=', 'service')
            ->with(['variants', 'unit:id,name', 'department:id,name'])
            // Inactive products are hidden unless stock is still on hand.
            ->where(function ($query) use ($branchId) {
                $query->where('is_active', true)
                    ->orWhereExists(function ($subQuery) use ($branchId) {
                        $subQuery->selectRaw('1')
                            ->from('inventory_balances')
                            ->whereColumn('inventory_balances.product_id', 'products.id')
                            ->where('inventory_balances.branch_id', $branchId)
                            ->where('quantity', '!=', 0);
                    });
            })
            ->when($departmentId !== null, fn ($query) => $query->where(
                fn ($query) => $query->where('department_id', $departmentId)->orWhereNull('department_id'),
            ))
            ->orderBy('name')
            ->orderBy('id')
            ->get();

        $balances = InventoryBalance::query()
            ->where('branch_id', $branchId)
            ->get()
            ->keyBy(fn ($balance) => $this->lineKey($balance->product_id, $balance->variant_id));

        $soldByLine = collect();

        if ($phase === 'close' && $session !== null) {
            $saleIds = Sale::query()
                ->where('sale_session_id', $session->id)
                ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
                ->pluck('id');

            $soldByLine = SaleItem::query()
                ->whereIn('sale_id', $saleIds)
                ->selectRaw('product_id, variant_id, SUM(quantity) AS sold_qty')
                ->groupBy('product_id', 'variant_id')
                ->get()
                ->keyBy(fn ($item) => $this->lineKey($item->product_id, $item->variant_id));
        }

        $openingByLine = collect();

        if ($phase === 'close' && $session !== null) {
            $openCount = SaleSessionStockCount::query()
                ->where('sale_session_id', $session->id)
                ->where('phase', 'open')
                ->first();

            if ($openCount !== null) {
                $openingByLine = $openCount->lines()
                    ->get()
                    ->keyBy(fn ($line) => $this->lineKey($line->product_id, $line->variant_id));
            }
        }

        $rows = [];

        foreach ($products as $product) {
            $variants = $product->has_variants
                ? $product->variants->where('is_active', true)->values()
                : collect([null]);

            if ($variants->isEmpty()) {
                $variants = collect([null]);
            }

            foreach ($variants as $variant) {
                $key = $this->lineKey($product->id, $variant?->id);
                $systemQty = (float) ($balances[$key]->quantity ?? 0);
                $unitCost = (float) ($variant?->cost_price ?? $product->cost_price ?? 0);
                $unitName = $product->unit?->name;

                $row = [
                    'product_id' => (int) $product->id,
                    'variant_id' => $variant?->id === null ? null : (int) $variant->id,
                    'product_name' => $product->name,
                    'variant_name' => $variant?->name,
                    'sku' => $variant?->sku ?? $product->sku,
                    'unit' => $unitName,
                    'department_id' => $product->department_id === null ? null : (int) $product->department_id,
                    'department_name' => $product->department?->name,
                    'system_qty' => round($systemQty, 3),
                    'unit_cost' => round($unitCost, 2),
                    'system_value' => round($systemQty * $unitCost, 2),
                    'sold_qty' => $phase === 'close'
                        ? round((float) ($soldByLine[$key]->sold_qty ?? 0), 3)
                        : null,
                    'opening_counted_qty' => $phase === 'close' && $openingByLine->has($key)
                        ? (float) $openingByLine[$key]->counted_qty
                        : null,
                ];

                $rows[] = $row;
            }
        }

        return $rows;
    }

    /**
     * @param  array<int, array<string, mixed>>  $rows
     * @return array<string, float|int>
     */
    private function totals(array $rows): array
    {
        $systemQty = 0.0;
        $countedQty = 0.0;
        $varianceQty = 0.0;
        $systemValue = 0.0;
        $countedValue = 0.0;
        $discrepancies = 0;

        foreach ($rows as $row) {
            $system = (float) ($row['system_qty'] ?? 0);
            $counted = (float) ($row['counted_qty'] ?? $system);
            $variance = round($counted - $system, 3);

            $systemQty += $system;
            $countedQty += $counted;
            $varianceQty += $variance;
            $systemValue += (float) ($row['system_value'] ?? 0);
            $countedValue += isset($row['counted_value'])
                ? (float) $row['counted_value']
                : round($counted * (float) ($row['unit_cost'] ?? 0), 2);

            if (abs($variance) >= 0.001) {
                $discrepancies++;
            }
        }

        return [
            'system_qty' => round($systemQty, 3),
            'counted_qty' => round($countedQty, 3),
            'variance_qty' => round($varianceQty, 3),
            'system_value' => round($systemValue, 2),
            'counted_value' => round($countedValue, 2),
            'variance_value' => round($countedValue - $systemValue, 2),
            'line_count' => count($rows),
            'discrepancy_count' => $discrepancies,
        ];
    }

    private function resolveShift(User $user, ?int $shiftId, ?SaleSession $session): Shift
    {
        if ($session?->shift !== null) {
            return $session->shift;
        }

        if ($shiftId !== null) {
            $shift = Shift::query()->findOrFail($shiftId);

            if ($shift->status !== 'open') {
                throw new ApiException('NO_OPEN_SHIFT', 'A shift must be opened before stock can be confirmed.', 422);
            }

            return $shift;
        }

        $branchId = TenantContext::branchId();
        $shift = Shift::query()
            ->where('status', 'open')
            ->when($branchId, fn ($query) => $query->where('branch_id', $branchId))
            ->latest('opened_at')
            ->first();

        if ($shift === null) {
            throw new ApiException('NO_OPEN_SHIFT', 'A shift must be opened before stock can be confirmed.', 422);
        }

        return $shift;
    }

    private function departmentScope(User $user): ?int
    {
        if ($user->can('shifts.operate') || $user->isSuperAdmin()) {
            return null;
        }

        return $user->departmentId();
    }

    private function lineKey(mixed $productId, mixed $variantId): string
    {
        return (int) $productId.':'.($variantId === null ? '0' : (int) $variantId);
    }
}
