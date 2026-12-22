<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Audit;
use App\Models\AuditExecution;
use App\Models\AuditLine;
use App\Models\AuditLog;
use App\Models\InventoryBalance;
use App\Models\InventoryTransaction;
use App\Models\Notification;
use App\Models\Product;
use App\Models\StockAdjustment;
use App\Models\StockBatch;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class AuditService
{
    public function create(User $auditor, array $data): Audit
    {
        $branchId = $data['branch_id'] ?? TenantContext::branchId();
        $vault = VaultService::assertVault((string) ($data['vault'] ?? 'pos_sale'));
        $date = $data['audit_date'] ?? now()->toDateString();
        $snapshotAt = now();

        $audit = DB::transaction(function () use ($auditor, $branchId, $vault, $date, $snapshotAt) {
            $audit = Audit::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'vault' => $vault,
                'reference' => ReferenceGenerator::make('AUD'),
                'auditor_id' => $auditor->id,
                'audit_date' => $date,
                'status' => 'draft',
                'system_snapshot_at' => $snapshotAt,
                'summary' => $this->summary(collect()),
            ]);

            $batches = StockBatch::query()
                ->with(['product:id,name,sku,cost_price', 'variant:id,sku'])
                ->where('vault', $vault)
                ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
                ->where('quantity_available', '>', 0)
                ->orderBy('product_id')
                ->orderBy('id')
                ->get();

            foreach ($batches as $batch) {
                $product = $batch->product;

                if ($product === null) {
                    continue;
                }

                $qty = round((float) $batch->quantity_available, 3);
                $cost = (float) ($batch->cost_price ?: $product->cost_price);

                AuditLine::create([
                    'audit_id' => $audit->id,
                    'vault' => $vault,
                    'product_id' => (int) $product->id,
                    'variant_id' => $batch->variant_id === null ? null : (int) $batch->variant_id,
                    'batch_id' => (int) $batch->id,
                    'batch_number' => $batch->batch_number,
                    'expiry_date' => $batch->expiry_date,
                    'freshness_date' => $batch->freshness_date,
                    'product_name' => $product->name,
                    'sku' => $batch->variant?->sku ?? $product->sku,
                    'category' => $product->category?->name,
                    'system_qty' => $qty,
                    'counted_qty' => null,
                    'variance_qty' => 0,
                    'unit_cost' => $cost,
                    'system_value' => round($qty * $cost, 2),
                    'counted_value' => 0,
                    'variance_value' => 0,
                ]);
            }

            return $audit;
        });

        AuditLog::record('audit.created', 'audit', $audit->id, ['reference' => $audit->reference]);

        return $audit->load(['lines', 'branch', 'auditor']);
    }

    public function update(Audit $audit, User $user, array $data): Audit
    {
        $this->assertDraft($audit);

        if ((int) $audit->auditor_id !== (int) $user->id && ! $user->can('audit.execute')) {
            throw new ApiException('FORBIDDEN', 'Only the assigned auditor can edit this report.', 403);
        }

        DB::transaction(function () use ($audit, $data) {
            $audit->forceFill(array_filter([
                'general_findings' => $data['general_findings'] ?? null,
                'recommendations' => $data['recommendations'] ?? null,
            ], fn ($value) => $value !== null))->save();

            foreach ($data['lines'] ?? [] as $input) {
                $line = AuditLine::query()
                    ->where('audit_id', $audit->id)
                    ->findOrFail((int) ($input['id'] ?? 0));

                $counted = $input['counted_qty'] ?? null;
                $countedQty = $counted === null || $counted === '' ? null : round((float) $counted, 3);

                if ($countedQty !== null && $countedQty < 0) {
                    throw new ApiException('validation_error', 'Counted quantity cannot be negative.', 422);
                }

                $varianceQty = $countedQty === null
                    ? 0
                    : round($countedQty - (float) $line->system_qty, 3);
                $countedValue = $countedQty === null ? 0 : round($countedQty * (float) $line->unit_cost, 2);
                $note = isset($input['note']) ? mb_substr(trim((string) $input['note']), 0, 255) : null;

                $line->forceFill([
                    'counted_qty' => $countedQty,
                    'variance_qty' => $varianceQty,
                    'counted_value' => $countedValue,
                    'variance_value' => round($countedValue - (float) $line->system_value, 2),
                    'note' => $note === '' ? null : $note,
                ])->save();
            }

            $audit->forceFill(['summary' => $this->summary($audit->lines()->get())])->save();
        });

        AuditLog::record('audit.updated', 'audit', $audit->id, ['reference' => $audit->reference]);

        return $audit->fresh(['lines', 'branch', 'auditor']);
    }

    public function submit(Audit $audit, User $user): Audit
    {
        $this->assertDraft($audit);

        $summary = $this->summary($audit->lines()->get());

        if (($summary['counted_lines'] ?? 0) < 1) {
            throw new ApiException('AUDIT_NO_COUNTS', 'Count at least one product before submitting.', 422);
        }

        if (trim((string) $audit->general_findings) === '') {
            throw new ApiException('AUDIT_FINDINGS_REQUIRED', 'General findings are required before submitting.', 422);
        }

        $audit->forceFill([
            'status' => 'submitted',
            'submitted_at' => now(),
            'summary' => $summary,
        ])->save();

        AuditLog::record('audit.submitted', 'audit', $audit->id, ['reference' => $audit->reference]);

        $this->notifyRole('audit.submitted', 'Stock audit submitted', $audit, 'Business Admin');

        return $audit->fresh(['lines', 'branch', 'auditor']);
    }

    public function execute(Audit $audit, User $admin): Audit
    {
        if ($audit->executed_at !== null || $audit->status === 'executed') {
            throw new ApiException('AUDIT_ALREADY_EXECUTED', 'This audit has already been executed.', 422);
        }

        if ($audit->status !== 'submitted') {
            throw new ApiException('AUDIT_NOT_SUBMITTED', 'Only a submitted audit can be executed.', 422);
        }

        DB::transaction(function () use ($audit, $admin) {
            foreach ($audit->lines as $line) {
                $variance = round((float) $line->variance_qty, 3);

                if ($line->counted_qty === null || abs($variance) < 0.001) {
                    continue;
                }

                $vault = $line->vault ?: 'pos_sale';
                $reason = sprintf('Audit %s - %s', $audit->reference, $line->product_name);
                $adjustment = StockAdjustment::create([
                    'business_id' => (int) $audit->business_id,
                    'branch_id' => (int) $audit->branch_id,
                    'vault' => $vault,
                    'product_id' => (int) $line->product_id,
                    'variant_id' => $line->variant_id === null ? null : (int) $line->variant_id,
                    'batch_id' => $line->batch_id === null ? null : (int) $line->batch_id,
                    'quantity' => $variance,
                    'balance_before' => (float) $line->system_qty,
                    'status' => 'approved',
                    'reason' => $reason,
                    'created_by' => (int) $audit->auditor_id,
                    'decided_by' => $admin->id,
                    'decided_at' => now(),
                ]);
                $reference = 'ADJ-'.$adjustment->id;

                if ($variance < 0) {
                    $source = $line->batch_id === null
                        ? null
                        : StockBatch::query()->whereKey((int) $line->batch_id)->lockForUpdate()->first();
                    if ($source === null || (float) $source->quantity_available + 0.0001 < abs($variance)) {
                        $source = StockBatch::query()
                            ->where('business_id', (int) $audit->business_id)
                            ->where('branch_id', (int) $audit->branch_id)
                            ->where('vault', $vault)
                            ->where('product_id', (int) $line->product_id)
                            ->where('variant_id', $line->variant_id === null ? null : (int) $line->variant_id)
                            ->where('quantity_available', '>', 0)
                            ->orderByRaw('expiry_date IS NULL, expiry_date asc')
                            ->orderBy('id')
                            ->lockForUpdate()
                            ->first();
                    }
                    if ($source === null || (float) $source->quantity_available + 0.0001 < abs($variance)) {
                        throw new ApiException('INSUFFICIENT_VAULT_STOCK', 'Not enough stock in the audited vault to apply this variance.', 422);
                    }
                    $source->quantity_available = round((float) $source->quantity_available + $variance, 3);
                    if ($source->quantity_available <= 0.0001) {
                        $source->quantity_available = 0;
                        $source->status = 'depleted';
                    }
                    $source->save();
                    $affectedBatchId = (int) $source->id;
                } else {
                    $target = $line->batch_id === null
                        ? null
                        : StockBatch::query()->whereKey((int) $line->batch_id)->lockForUpdate()->first();
                    if ($target !== null) {
                        $target->quantity_received = round((float) $target->quantity_received + $variance, 3);
                        $target->quantity_available = round((float) $target->quantity_available + $variance, 3);
                        $target->status = 'available';
                        $target->save();
                    } else {
                        $target = StockBatch::create([
                            'business_id' => (int) $audit->business_id,
                            'branch_id' => (int) $audit->branch_id,
                            'vault' => $vault,
                            'product_id' => (int) $line->product_id,
                            'variant_id' => $line->variant_id === null ? null : (int) $line->variant_id,
                            'batch_number' => $line->batch_number ?: app(BatchNumberGenerator::class)->next(),
                            'expiry_date' => $line->expiry_date,
                            'freshness_date' => $line->freshness_date,
                            'quantity_received' => $variance,
                            'quantity_available' => $variance,
                            'cost_price' => (float) $line->unit_cost,
                            'status' => 'available',
                        ]);
                    }
                    $affectedBatchId = (int) $target->id;
                }

                InventoryTransaction::create([
                    'business_id' => (int) $audit->business_id,
                    'branch_id' => (int) $audit->branch_id,
                    'vault' => $vault,
                    'product_id' => (int) $line->product_id,
                    'variant_id' => $line->variant_id === null ? null : (int) $line->variant_id,
                    'batch_id' => $affectedBatchId,
                    'type' => 'adjustment',
                    'quantity' => $variance,
                    'reason' => $reason,
                    'reference' => $reference,
                    'happened_at' => now(),
                    'created_by' => $admin->id,
                ]);

                // Only the POS/SALE vault contributes to the branch-level balance.
                if ($vault === 'pos_sale') {
                    app(InventoryService::class)->move(
                        (int) $audit->branch_id,
                        (int) $line->product_id,
                        $line->variant_id === null ? null : (int) $line->variant_id,
                        $variance,
                        'adjustment',
                        $reason,
                        $reference,
                        $affectedBatchId,
                        $admin->id,
                        'pos_sale',
                        false,
                    );
                }

                $adjustment->forceFill([
                    'balance_after' => round((float) $line->system_qty + $variance, 3),
                ])->save();

                AuditExecution::create([
                    'audit_id' => $audit->id,
                    'audit_line_id' => $line->id,
                    'stock_adjustment_id' => $adjustment->id,
                    'quantity' => $variance,
                    'created_by' => $admin->id,
                ]);

                app(AccountingService::class)->postOnce(
                    $variance < 0 ? 'debit' : 'credit',
                    'expense',
                    'Stock Audit',
                    'ADJ-'.$adjustment->id,
                    abs((float) $line->variance_value),
                    'audit_execution',
                    (int) $adjustment->id,
                    (int) $audit->branch_id,
                    $admin->id,
                    $audit->audit_date instanceof Carbon ? $audit->audit_date : Carbon::parse((string) $audit->audit_date),
                );
            }

            $audit->forceFill([
                'status' => 'executed',
                'executed_by' => $admin->id,
                'executed_at' => now(),
            ])->save();
        });

        AuditLog::record('audit.executed', 'audit', $audit->id, [
            'reference' => $audit->reference,
            'lines' => $audit->executions()->count(),
        ]);

        if ($audit->auditor_id !== null && (int) $audit->auditor_id !== (int) $admin->id) {
            Notification::notify(
                (int) $audit->auditor_id,
                'audit.executed',
                'Audit executed',
                sprintf('%s was executed by %s.', $audit->reference, $admin->name),
                ['audit_id' => (int) $audit->id, 'reference' => $audit->reference],
                $audit->branch_id === null ? null : (int) $audit->branch_id,
            );
        }

        return $audit->fresh(['lines', 'branch', 'auditor', 'executions']);
    }

    public function cancel(Audit $audit, User $user, ?string $reason): Audit
    {
        if (! in_array($audit->status, ['draft', 'submitted'], true)) {
            throw new ApiException('AUDIT_NOT_CANCELLABLE', 'This audit can no longer be cancelled.', 422);
        }

        $audit->forceFill(['status' => 'cancelled', 'cancel_reason' => $reason])->save();
        AuditLog::record('audit.cancelled', 'audit', $audit->id, ['reference' => $audit->reference]);

        return $audit->fresh(['lines', 'branch', 'auditor']);
    }

    private function summary($lines): array
    {
        $lines = collect($lines);

        $counted = $lines->filter(fn ($line) => $line->counted_qty !== null);
        $variances = $counted->filter(fn ($line) => abs((float) $line->variance_qty) >= 0.001);

        return [
            'line_count' => $lines->count(),
            'counted_lines' => $counted->count(),
            'discrepancy_count' => $variances->count(),
            'variance_qty' => round((float) $counted->sum('variance_qty'), 3),
            'absolute_variance_qty' => round((float) $variances->sum(fn ($line) => abs((float) $line->variance_qty)), 3),
            'variance_value' => round((float) $counted->sum('variance_value'), 2),
            'absolute_variance_value' => round((float) $variances->sum(fn ($line) => abs((float) $line->variance_value)), 2),
        ];
    }

    private function assertDraft(Audit $audit): void
    {
        if ($audit->status !== 'draft') {
            throw new ApiException('AUDIT_NOT_DRAFT', 'Only draft audits can be edited.', 422);
        }
    }

    private function notifyRole(string $type, string $title, Audit $audit, string $role): void
    {
        $users = User::query()
            ->where('business_id', $audit->business_id)
            ->get()
            ->filter(fn (User $user) => $user->hasRole($role));

        foreach ($users as $user) {
            Notification::notify(
                (int) $user->id,
                $type,
                $title,
                sprintf('Audit %s was submitted with %d discrepancies.', $audit->reference, $audit->summary['discrepancy_count'] ?? 0),
                ['audit_id' => (int) $audit->id, 'reference' => $audit->reference],
                $audit->branch_id === null ? null : (int) $audit->branch_id,
            );
        }
    }
}
