<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\BankReconciliation;
use App\Models\CustomerDepositLedgerEntry;
use App\Models\Expense;
use App\Models\FinancialAudit;
use App\Models\FinancialAuditLine;
use App\Models\FinancialAuditReview;
use App\Models\FinancialAuditVariance;
use App\Models\Notification;
use App\Models\Payment;
use App\Models\PettyCashTransaction;
use App\Models\SupplierPayment;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class FinancialAuditService
{
    public const STATUSES = ['pending', 'seen', 'confirmed', 'mismatch', 'missing_evidence', 'disputed', 'not_applicable'];

    public const CATEGORIES = [
        'sale_payment' => 'Sales Payments',
        'customer_deposit' => 'Customer Deposits',
        'customer_refund' => 'Customer Refunds',
        'customer_charge' => 'Customer Charges',
        'supplier_payment' => 'Supplier Payments',
        'expense' => 'Expense Entries',
        'salary' => 'Salaries',
        'petty_cash' => 'Petty Cash Movements',
        'bank_reconciliation' => 'Bank Reconciliations',
    ];

    public function create(User $auditor, array $data): FinancialAudit
    {
        $from = Carbon::parse($data['period_from'])->startOfDay();
        $to = Carbon::parse($data['period_to'])->endOfDay();
        $branchId = $data['branch_id'] ?? \App\Support\TenantContext::branchId();
        $categories = $this->resolveCategories($data['categories'] ?? null);

        if ($to->lt($from)) {
            throw new ApiException('validation_error', 'The end date must be after the start date.', 422);
        }

        $audit = DB::transaction(function () use ($auditor, $data, $from, $to, $branchId, $categories) {
            $audit = FinancialAudit::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'reference' => ReferenceGenerator::make('FAU'),
                'title' => trim($data['title']),
                'categories' => array_values($categories),
                'period_from' => $from->toDateString(),
                'period_to' => $to->toDateString(),
                'auditor_id' => $auditor->id,
                'status' => 'draft',
            ]);

            foreach ($this->collectTransactions($from, $to, $branchId, $categories) as $row) {
                FinancialAuditLine::create(array_merge([
                    'financial_audit_id' => $audit->id,
                    'review_status' => 'pending',
                ], $row));
            }

            $audit->forceFill(['summary' => $this->summary($audit->lines()->get())])->save();

            return $audit;
        });

        AuditLog::record('finance_audit.created', 'financial_audit', $audit->id, [
            'reference' => $audit->reference,
            'categories' => array_values($categories),
        ]);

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
        $bankAmount = isset($data['bank_amount']) && $data['bank_amount'] !== ''
            ? round((float) $data['bank_amount'], 2)
            : $line->bank_amount;
        $variance = $bankAmount === null
            ? null
            : round($bankAmount - (float) $line->amount, 2);
        $isSeen = in_array($status, ['seen', 'confirmed'], true);

        $line->forceFill([
            'review_status' => $status,
            'bank_reference' => array_key_exists('bank_reference', $data) ? $data['bank_reference'] : $line->bank_reference,
            'bank_statement_date' => array_key_exists('bank_statement_date', $data) ? $data['bank_statement_date'] : $line->bank_statement_date,
            'bank_amount' => $bankAmount,
            'bank_variance' => $variance,
            'comment' => array_key_exists('comment', $data) ? $data['comment'] : $line->comment,
            'evidence_path' => $data['evidence_path'] ?? $line->evidence_path,
            'reviewed_by' => $user->id,
            'reviewed_at' => now(),
            'seen_at' => $isSeen ? ($line->seen_at ?? now()) : null,
            'seen_by' => $isSeen ? ($line->seen_by ?? $user->id) : null,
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
                throw new ApiException('AUDIT_REVIEW_INCOMPLETE', 'Every transaction must be marked seen or reviewed before submission.', 422);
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

        $lines = $audit->lines()->get();
        $posted = 0;

        foreach ($lines as $line) {
            $bankVariance = $line->bank_variance !== null
                ? round((float) $line->bank_variance, 2)
                : ($line->bank_amount !== null ? round((float) $line->bank_amount - (float) $line->amount, 2) : null);
            $flagged = in_array($line->review_status, ['mismatch', 'disputed', 'missing_evidence'], true)
                || ($bankVariance !== null && abs($bankVariance) > 0.005);

            if (! $flagged) {
                continue;
            }

            FinancialAuditVariance::updateOrCreate(
                [
                    'financial_audit_id' => $audit->id,
                    'financial_audit_line_id' => $line->id,
                ],
                [
                    'business_id' => $audit->business_id,
                    'branch_id' => $audit->branch_id,
                    'category' => self::CATEGORIES[$line->source_type] ?? ucwords(str_replace('_', ' ', (string) $line->source_type)),
                    'reference' => $line->sale_reference,
                    'description' => $line->description ?: ($line->counterparty ?? $line->customer_name),
                    'direction' => $line->direction,
                    'system_amount' => (float) $line->amount,
                    'bank_amount' => $line->bank_amount,
                    'variance' => $bankVariance ?? 0.0,
                    'review_status' => $line->review_status,
                    'transaction_date' => $line->sale_date,
                    'comment' => $line->comment,
                    'posted_by' => $user->id,
                ],
            );
            $posted++;
        }

        $summary = $this->summary($lines);
        $summary['variance_rows_posted'] = $posted;

        $audit->forceFill([
            'status' => 'finalized',
            'finalized_by' => $user->id,
            'finalized_at' => now(),
            'notes' => $notes,
            'summary' => $summary,
        ])->save();

        AuditLog::record('finance_audit.finalized', 'financial_audit', $audit->id, [
            'reference' => $audit->reference,
            'variance_rows_posted' => $posted,
        ]);

        if ($audit->auditor_id !== null && (int) $audit->auditor_id !== (int) $user->id) {
            Notification::notify(
                (int) $audit->auditor_id,
                'finance_audit.finalized',
                'Financial audit finalized',
                sprintf('%s was finalized by %s (%d variance entries posted).', $audit->reference, $user->name, $posted),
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

    private function resolveCategories(?array $categories): array
    {
        $requested = is_array($categories) ? array_values(array_filter($categories, 'is_string')) : array_keys(self::CATEGORIES);
        $valid = array_values(array_intersect($requested, array_keys(self::CATEGORIES)));

        if ($valid === []) {
            throw new ApiException('validation_error', 'Select at least one category to audit.', 422);
        }

        return $valid;
    }

    private function collectTransactions(Carbon $from, Carbon $to, ?int $branchId, array $categories): array
    {
        $rows = [];

        if (in_array('sale_payment', $categories, true)) {
            $payments = Payment::query()
                ->with(['sale.user', 'sale.branch', 'customer'])
                ->whereBetween('created_at', [$from, $to])
                ->whereNotIn('status', ['cancelled', 'void', 'rejected'])
                ->when($branchId !== null, fn ($q) => $q->where(fn ($q) => $q->where('branch_id', $branchId)->orWhereNull('branch_id')))
                ->orderBy('created_at')
                ->get();

            foreach ($payments as $payment) {
                $rows[] = [
                    'source_type' => 'sale_payment',
                    'source_id' => (int) $payment->id,
                    'direction' => 'inflow',
                    'sale_id' => $payment->sale_id,
                    'payment_id' => (int) $payment->id,
                    'sale_reference' => $payment->reference ?: ($payment->sale?->reference ?? 'PAY-'.$payment->id),
                    'sale_date' => $payment->created_at?->toDateString(),
                    'description' => 'Sales payment'.($payment->sale?->reference ? ' · '.$payment->sale->reference : ''),
                    'counterparty' => $payment->customer?->name,
                    'customer_name' => $payment->customer?->name,
                    'sales_rep' => $payment->sale?->user?->name,
                    'branch' => $payment->sale?->branch?->name,
                    'amount' => (float) $payment->amount,
                    'payment_method' => $payment->method,
                    'sale_status' => $payment->sale?->status,
                    'payment_status' => $payment->status,
                ];
            }
        }

        if (array_intersect(['customer_deposit', 'customer_refund', 'customer_charge'], $categories) !== []) {
            $entries = CustomerDepositLedgerEntry::query()
                ->with(['customer', 'deposit'])
                ->whereBetween('happened_at', [$from, $to])
                ->when($branchId !== null, fn ($q) => $q->whereHas('deposit', fn ($q) => $q->where(fn ($q) => $q->where('branch_id', $branchId)->orWhereNull('branch_id'))))
                ->orderBy('happened_at')
                ->get();

            foreach ($entries as $entry) {
                $category = match ($entry->type) {
                    'deposit', 'reversal' => 'customer_deposit',
                    'refund' => 'customer_refund',
                    'deduction' => 'customer_charge',
                    default => null,
                };

                if ($category === null || ! in_array($category, $categories, true)) {
                    continue;
                }

                $rows[] = [
                    'source_type' => $category,
                    'source_id' => (int) $entry->id,
                    'direction' => in_array($entry->type, ['deposit', 'reversal'], true) ? 'inflow' : 'outflow',
                    'sale_id' => $entry->sale_id,
                    'sale_reference' => $entry->reference ?: ($entry->deposit?->reference ?? 'CDL-'.$entry->id),
                    'sale_date' => $entry->happened_at?->toDateString(),
                    'description' => ucfirst((string) $entry->type).' · '.($entry->description ?: 'Customer deposit ledger'),
                    'counterparty' => $entry->customer?->name,
                    'customer_name' => $entry->customer?->name,
                    'sales_rep' => $entry->creator?->name,
                    'branch' => $entry->deposit?->branch?->name,
                    'amount' => (float) $entry->amount,
                    'payment_method' => null,
                    'sale_status' => null,
                    'payment_status' => $entry->type,
                ];
            }
        }

        if (in_array('supplier_payment', $categories, true)) {
            $payments = SupplierPayment::query()
                ->with('supplier')
                ->whereBetween('payment_date', [$from, $to])
                ->whereNotIn('status', ['cancelled', 'void', 'rejected'])
                ->orderBy('payment_date')
                ->get();

            foreach ($payments as $payment) {
                $rows[] = [
                    'source_type' => 'supplier_payment',
                    'source_id' => (int) $payment->id,
                    'direction' => 'outflow',
                    'sale_reference' => $payment->reference ?: 'SP-'.$payment->id,
                    'sale_date' => $payment->payment_date?->toDateString(),
                    'description' => 'Supplier payment · '.($payment->supplier?->name ?? 'Supplier'),
                    'counterparty' => $payment->supplier?->name,
                    'customer_name' => null,
                    'sales_rep' => $payment->recorder?->name,
                    'branch' => null,
                    'amount' => (float) $payment->amount,
                    'payment_method' => $payment->method,
                    'sale_status' => null,
                    'payment_status' => $payment->status,
                ];
            }
        }

        if (array_intersect(['expense', 'salary'], $categories) !== []) {
            $expenses = Expense::query()
                ->with(['category', 'branch', 'submitter'])
                ->whereBetween('expense_date', [$from, $to])
                ->where('status', '!=', 'rejected')
                ->when($branchId !== null, fn ($q) => $q->where(fn ($q) => $q->where('branch_id', $branchId)->orWhereNull('branch_id')))
                ->orderBy('expense_date')
                ->get();

            foreach ($expenses as $expense) {
                $isSalary = $expense->salary_month !== null
                    || strtolower((string) $expense->category?->name) === 'salary';
                $category = $isSalary ? 'salary' : 'expense';

                if (! in_array($category, $categories, true)) {
                    continue;
                }

                $rows[] = [
                    'source_type' => $category,
                    'source_id' => (int) $expense->id,
                    'direction' => 'outflow',
                    'sale_reference' => $expense->reference ?: 'EXP-'.$expense->id,
                    'sale_date' => $expense->expense_date?->toDateString(),
                    'description' => $expense->description ?: ($expense->category?->name ?? 'Expense'),
                    'counterparty' => $expense->submitter?->name,
                    'customer_name' => null,
                    'sales_rep' => $expense->submitter?->name,
                    'branch' => $expense->branch?->name,
                    'amount' => (float) $expense->amount,
                    'payment_method' => null,
                    'sale_status' => null,
                    'payment_status' => $expense->status,
                ];
            }
        }

        if (in_array('petty_cash', $categories, true)) {
            $txns = PettyCashTransaction::query()
                ->with('account')
                ->whereBetween('transaction_date', [$from, $to])
                ->when($branchId !== null, fn ($q) => $q->whereHas('account', fn ($q) => $q->where(fn ($q) => $q->where('branch_id', $branchId)->orWhereNull('branch_id'))))
                ->orderBy('transaction_date')
                ->get();

            foreach ($txns as $txn) {
                $rows[] = [
                    'source_type' => 'petty_cash',
                    'source_id' => (int) $txn->id,
                    'direction' => $txn->type === 'topup' ? 'inflow' : 'outflow',
                    'sale_reference' => $txn->reference ?: 'PC-'.$txn->id,
                    'sale_date' => $txn->transaction_date?->toDateString(),
                    'description' => ($txn->type === 'topup' ? 'Petty cash funding' : 'Petty cash withdrawal').' · '.($txn->description ?: $txn->account?->name),
                    'counterparty' => $txn->payee,
                    'customer_name' => null,
                    'sales_rep' => $txn->creator?->name,
                    'branch' => null,
                    'amount' => (float) $txn->amount,
                    'payment_method' => null,
                    'sale_status' => null,
                    'payment_status' => $txn->type,
                ];
            }
        }

        if (in_array('bank_reconciliation', $categories, true)) {
            $recons = BankReconciliation::query()
                ->with('bankAccount')
                ->whereBetween('reconciliation_date', [$from, $to])
                ->orderBy('reconciliation_date')
                ->get();

            foreach ($recons as $recon) {
                $variance = round((float) $recon->variance, 2);
                if (abs($variance) < 0.005) {
                    continue;
                }

                $rows[] = [
                    'source_type' => 'bank_reconciliation',
                    'source_id' => (int) $recon->id,
                    'direction' => $variance > 0 ? 'inflow' : 'outflow',
                    'sale_reference' => 'BREC-'.$recon->id,
                    'sale_date' => $recon->reconciliation_date?->toDateString(),
                    'description' => 'Bank reconciliation variance · '.($recon->bankAccount?->name ?? 'Bank'),
                    'counterparty' => $recon->bankAccount?->name,
                    'customer_name' => null,
                    'sales_rep' => $recon->reconciler?->name,
                    'branch' => null,
                    'amount' => abs($variance),
                    'payment_method' => null,
                    'sale_status' => null,
                    'payment_status' => 'variance',
                ];
            }
        }

        usort($rows, fn ($a, $b) => strcmp((string) ($a['sale_date'] ?? ''), (string) ($b['sale_date'] ?? '')));

        return $rows;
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
        $varianceLines = $lines->filter(fn ($line) => $line->bank_amount !== null || $line->bank_variance !== null);
        $reviewed = $counted - ($counts['pending'] ?? 0);
        $seen = ($counts['seen'] ?? 0) + ($counts['confirmed'] ?? 0);

        return [
            'lines' => $counted,
            'seen' => $seen,
            'reviewed' => $reviewed,
            'by_status' => $counts,
            'total_value' => round((float) $lines->sum('amount'), 2),
            'reviewed_value' => round((float) $lines->where('review_status', '!=', 'pending')->sum('amount'), 2),
            'mismatch_value' => round((float) $lines->where('review_status', 'mismatch')->sum('amount'), 2),
            'disputed_value' => round((float) $lines->where('review_status', 'disputed')->sum('amount'), 2),
            'bank_variance' => round((float) $varianceLines->sum(fn ($line) => (float) ($line->bank_variance ?? ((float) $line->bank_amount - (float) $line->amount))), 2),
            'evidence_count' => $withEvidence,
            'evidence_pct' => $counted > 0 ? round($withEvidence / $counted * 100, 1) : 0,
        ];
    }
}
