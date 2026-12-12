<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\FinancialAudit;
use App\Models\FinancialAuditLine;
use App\Models\FinancialAuditReview;
use App\Models\Notification;
use App\Models\Payment;
use App\Models\Sale;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class FinancialAuditService
{
    public const STATUSES = ['pending', 'confirmed', 'mismatch', 'missing_evidence', 'disputed', 'not_applicable'];

    public function create(User $auditor, array $data): FinancialAudit
    {
        $from = Carbon::parse($data['period_from'])->startOfDay();
        $to = Carbon::parse($data['period_to'])->endOfDay();
        $branchId = $data['branch_id'] ?? null;

        if ($to->lt($from)) {
            throw new ApiException('validation_error', 'The end date must be after the start date.', 422);
        }

        $audit = DB::transaction(function () use ($auditor, $data, $from, $to, $branchId) {
            $audit = FinancialAudit::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'reference' => ReferenceGenerator::make('FAU'),
                'title' => trim($data['title']),
                'period_from' => $from->toDateString(),
                'period_to' => $to->toDateString(),
                'auditor_id' => $auditor->id,
                'status' => 'draft',
            ]);

            $sales = Sale::query()
                ->with(['customer', 'user', 'branch', 'payments'])
                ->whereBetween('created_at', [$from, $to])
                ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
                ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
                ->orderBy('created_at')
                ->get();

            foreach ($sales as $sale) {
                $payment = $sale->payments->first();

                FinancialAuditLine::create([
                    'financial_audit_id' => $audit->id,
                    'sale_id' => (int) $sale->id,
                    'payment_id' => $payment === null ? null : (int) $payment->id,
                    'sale_reference' => $sale->reference,
                    'sale_date' => $sale->created_at?->toDateString(),
                    'customer_name' => $sale->customer?->name,
                    'sales_rep' => $sale->user?->name,
                    'branch' => $sale->branch?->name,
                    'amount' => (float) $sale->total,
                    'payment_method' => $payment?->method ?? ($sale->payment_status === 'credit' ? 'credit' : 'unpaid'),
                    'sale_status' => $sale->status,
                    'payment_status' => $sale->payment_status,
                    'review_status' => 'pending',
                ]);
            }

            $audit->forceFill(['summary' => $this->summary($audit->lines()->get())])->save();

            return $audit;
        });

        AuditLog::record('finance_audit.created', 'financial_audit', $audit->id, ['reference' => $audit->reference]);

        return $audit->load('lines');
    }

    public function review(FinancialAuditLine $line, User $user, array $data): FinancialAuditLine
    {
        $audit = FinancialAudit::query()->findOrFail($line->financial_audit_id);

        if ($audit->status !== 'draft') {
            throw new ApiException('AUDIT_NOT_DRAFT', 'Only draft audits can be reviewed.', 422);
        }

        $status = $data['review_status'] ?? $line->review_status;

        if (! in_array($status, self::STATUSES, true)) {
            throw new ApiException('validation_error', 'Invalid review status.', 422);
        }

        $previous = $line->review_status;

        $line->forceFill([
            'review_status' => $status,
            'bank_reference' => $data['bank_reference'] ?? null,
            'bank_statement_date' => $data['bank_statement_date'] ?? null,
            'bank_amount' => isset($data['bank_amount']) && $data['bank_amount'] !== ''
                ? round((float) $data['bank_amount'], 2)
                : null,
            'comment' => $data['comment'] ?? null,
            'evidence_path' => $data['evidence_path'] ?? $line->evidence_path,
            'reviewed_by' => $user->id,
            'reviewed_at' => now(),
        ])->save();

        FinancialAuditReview::create([
            'financial_audit_line_id' => $line->id,
            'actor_id' => $user->id,
            'previous_status' => $previous,
            'new_status' => $status,
            'comment' => $data['comment'] ?? null,
        ]);

        $audit->forceFill(['summary' => $this->summary($audit->lines()->get())])->save();

        return $line;
    }

    public function submit(FinancialAudit $audit): FinancialAudit
    {
        if ($audit->status !== 'draft') {
            throw new ApiException('AUDIT_NOT_DRAFT', 'Only draft audits can be submitted.', 422);
        }

        $lines = $audit->lines()->get();

        foreach ($lines as $line) {
            if ($line->review_status === 'pending') {
                throw new ApiException('AUDIT_REVIEW_INCOMPLETE', 'Every sale must be reviewed before submission.', 422);
            }

            if (in_array($line->review_status, ['mismatch', 'disputed'], true) && trim((string) $line->comment) === '') {
                throw new ApiException('AUDIT_COMMENT_REQUIRED', 'Mismatches and disputes require a comment.', 422);
            }
        }

        $audit->forceFill([
            'status' => 'submitted',
            'submitted_at' => now(),
            'summary' => $this->summary($lines),
        ])->save();

        AuditLog::record('finance_audit.submitted', 'financial_audit', $audit->id, ['reference' => $audit->reference]);

        foreach (['Finance Officer', 'Business Admin'] as $role) {
            User::query()->whereHas('roles', fn ($q) => $q->where('name', $role))->get()->each(function (User $user) use ($audit) {
                Notification::notify(
                    (int) $user->id,
                    'finance_audit.submitted',
                    'Financial audit submitted',
                    sprintf('%s is ready for finalization.', $audit->reference),
                    ['audit_id' => (int) $audit->id, 'reference' => $audit->reference],
                    $audit->branch_id === null ? null : (int) $audit->branch_id,
                );
            });
        }

        return $audit->fresh('lines');
    }

    public function finalize(FinancialAudit $audit, User $user, ?string $notes): FinancialAudit
    {
        if ($audit->status !== 'submitted') {
            throw new ApiException('AUDIT_NOT_SUBMITTED', 'Only submitted audits can be finalized.', 422);
        }

        $audit->forceFill([
            'status' => 'finalized',
            'finalized_by' => $user->id,
            'finalized_at' => now(),
            'notes' => $notes,
        ])->save();

        AuditLog::record('finance_audit.finalized', 'financial_audit', $audit->id, ['reference' => $audit->reference]);

        if ($audit->auditor_id !== null && (int) $audit->auditor_id !== (int) $user->id) {
            Notification::notify(
                (int) $audit->auditor_id,
                'finance_audit.finalized',
                'Financial audit finalized',
                sprintf('%s was finalized by %s.', $audit->reference, $user->name),
                ['audit_id' => (int) $audit->id, 'reference' => $audit->reference],
                $audit->branch_id === null ? null : (int) $audit->branch_id,
            );
        }

        return $audit->fresh('lines');
    }

    public function cancel(FinancialAudit $audit, ?string $reason): FinancialAudit
    {
        if (! in_array($audit->status, ['draft', 'submitted'], true)) {
            throw new ApiException('AUDIT_NOT_CANCELLABLE', 'This audit can no longer be cancelled.', 422);
        }

        $audit->forceFill(['status' => 'cancelled', 'cancel_reason' => $reason])->save();
        AuditLog::record('finance_audit.cancelled', 'financial_audit', $audit->id, ['reference' => $audit->reference]);

        return $audit->fresh('lines');
    }

    private function summary($lines): array
    {
        $lines = collect($lines);
        $counted = $lines->count();
        $counts = array_fill_keys(self::STATUSES, 0);

        foreach ($lines as $line) {
            $counts[$line->review_status] = ($counts[$line->review_status] ?? 0) + 1;
        }

        $withEvidence = $lines->filter(fn ($line) => $line->evidence_path !== null)->count();
        $varianceLines = $lines->filter(fn ($line) => $line->bank_amount !== null);

        return [
            'lines' => $counted,
            'reviewed' => $counted - $counts['pending'],
            'by_status' => $counts,
            'total_value' => round((float) $lines->sum('amount'), 2),
            'reviewed_value' => round((float) $lines->where('review_status', '!=', 'pending')->sum('amount'), 2),
            'mismatch_value' => round((float) $lines->where('review_status', 'mismatch')->sum('amount'), 2),
            'disputed_value' => round((float) $lines->where('review_status', 'disputed')->sum('amount'), 2),
            'bank_variance' => round((float) $varianceLines->sum(fn ($line) => (float) $line->bank_amount - (float) $line->amount), 2),
            'evidence_count' => $withEvidence,
            'evidence_pct' => $counted > 0 ? round($withEvidence / $counted * 100, 1) : 0,
        ];
    }
}
