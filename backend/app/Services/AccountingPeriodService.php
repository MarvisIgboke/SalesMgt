<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AccountingPeriod;
use App\Models\AccountingPeriodCheck;
use App\Models\AccountingPeriodEvent;
use App\Models\AuditLog;
use App\Models\BankAccount;
use App\Models\BankReconciliation;
use App\Models\JournalEntry;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Carbon;

class AccountingPeriodService
{
    private const CHECKS = [
        ['code' => 'trial_balance', 'title' => 'Trial balance is balanced', 'description' => 'Confirm all posted journals balance.'],
        ['code' => 'cash_reconciliation', 'title' => 'Cash and bank reconciled', 'description' => 'Reconcile cash and bank balances to records.'],
        ['code' => 'receivables_review', 'title' => 'Receivables reviewed', 'description' => 'Review outstanding customer balances.'],
        ['code' => 'payables_review', 'title' => 'Payables reviewed', 'description' => 'Review outstanding supplier balances.'],
        ['code' => 'payroll_review', 'title' => 'Payroll and accruals reviewed', 'description' => 'Confirm payroll and accrual postings.'],
        ['code' => 'final_review', 'title' => 'Final management review', 'description' => 'Management sign-off before locking the period.'],
    ];

    /** @return array<int, array<string, mixed>> */
    public function list(): array
    {
        return AccountingPeriod::query()
            ->with('closer')
            ->orderByDesc('period')
            ->get()
            ->map(fn (AccountingPeriod $period) => $period->present())
            ->all();
    }

    /** A rolling calendar of recent months with their open/closed status. */
    public function calendar(int $months = 12): array
    {
        $existing = AccountingPeriod::query()
            ->with('closer')
            ->get()
            ->keyBy(fn (AccountingPeriod $period) => $period->period->toDateString());

        $out = [];
        $cursor = now()->startOfMonth();
        for ($i = 0; $i < $months; $i++) {
            $key = $cursor->toDateString();
            $period = $existing->get($key);
            $out[] = $period
                ? $period->present()
                : [
                    'id' => null,
                    'period' => $key,
                    'label' => $cursor->format('F Y'),
                    'status' => 'open',
                    'closed_by_name' => null,
                    'closed_at' => null,
                    'notes' => null,
                    'snapshot' => null,
                ];
            $cursor = $cursor->copy()->subMonth();
        }

        return $out;
    }

    public function checklist(string $period): array
    {
        $date = $this->normalize($period);
        $checks = $this->seedChecks($date);
        $bankSatisfied = $this->bankReconciliationSatisfied($date);

        return $checks->load('completer')->map(function (AccountingPeriodCheck $check) use ($bankSatisfied) {
            $data = $check->present();
            if ($check->code === 'cash_reconciliation') {
                $data['requires_bank_reconciliation'] = true;
                $data['bank_reconciliation_satisfied'] = $bankSatisfied;
            }

            return $data;
        })->all();
    }

    public function completeCheck(User $user, string $period, string $code, ?string $notes = null): array
    {
        $date = $this->normalize($period);
        $check = $this->queryChecks($date)->where('code', $code)->firstOrFail();
        $check->forceFill([
            'status' => 'completed',
            'completed_by' => $user->id,
            'completed_at' => now(),
            'notes' => $notes,
        ])->save();

        $this->recordEvent($date, 'check.completed', $user, $check->title, ['code' => $code]);

        return $check->load('completer')->present();
    }

    public function reopenCheck(User $user, string $period, string $code): array
    {
        $date = $this->normalize($period);
        $check = $this->queryChecks($date)->where('code', $code)->firstOrFail();
        $check->forceFill([
            'status' => 'pending',
            'completed_by' => null,
            'completed_at' => null,
            'notes' => null,
        ])->save();

        $this->recordEvent($date, 'check.reopened', $user, $check->title, ['code' => $code]);

        return $check->present();
    }

    public function completeAllChecks(User $user, string $period): array
    {
        $date = $this->normalize($period);
        foreach ($this->seedChecks($date) as $check) {
            if ($check->status === 'completed') {
                continue;
            }
            $check->forceFill([
                'status' => 'completed',
                'completed_by' => $user->id,
                'completed_at' => now(),
            ])->save();
        }

        $this->recordEvent($date, 'checks.completed_all', $user, 'All close checks completed.');

        return $this->checklist($date);
    }

    /** @return array<int, array<string, mixed>> */
    public function events(string $period): array
    {
        return AccountingPeriodEvent::query()
            ->with('actor')
            ->where('business_id', TenantContext::businessId())
            ->whereDate('period', $this->normalize($period))
            ->orderByDesc('id')
            ->get()
            ->map(fn (AccountingPeriodEvent $event) => $event->present())
            ->all();
    }

    public function close(User $user, string $period, ?string $notes = null): AccountingPeriod
    {
        $date = $this->normalize($period);
        $model = AccountingPeriod::query()
            ->where('business_id', TenantContext::businessId())
            ->whereDate('period', $date)
            ->first();

        if ($model === null) {
            $model = AccountingPeriod::create([
                'business_id' => TenantContext::businessId(),
                'period' => $date,
                'status' => 'open',
            ]);
        }

        if ($model->status === 'closed') {
            throw new ApiException('PERIOD_ALREADY_CLOSED', 'This period is already closed.', 422);
        }

        $checks = $this->seedChecks($date);
        $pending = $checks->where('is_mandatory', true)->where('status', '!=', 'completed');
        if ($pending->isNotEmpty()) {
            throw new ApiException(
                'CHECKLIST_INCOMPLETE',
                sprintf('Complete %d mandatory close check(s) before closing this period.', $pending->count()),
                422,
            );
        }

        if (! $this->bankReconciliationSatisfied($date)) {
            throw new ApiException(
                'BANK_RECONCILIATION_REQUIRED',
                'Reconcile every active bank account for this period before closing.',
                422,
            );
        }

        $snapshot = $this->snapshotFor($date);
        $model->forceFill([
            'status' => 'closed',
            'closed_by' => $user->id,
            'closed_at' => now(),
            'notes' => $notes,
            'snapshot' => $snapshot,
        ])->save();

        $this->recordEvent($date, 'period.closed', $user, $notes, $snapshot);

        return $model->load('closer');
    }

    public function reopen(User $user, string $period, ?string $reason = null): AccountingPeriod
    {
        $date = $this->normalize($period);
        $model = AccountingPeriod::query()
            ->where('business_id', TenantContext::businessId())
            ->whereDate('period', $date)
            ->first();

        if ($model === null || $model->status !== 'closed') {
            throw new ApiException('PERIOD_NOT_CLOSED', 'This period is not closed.', 422);
        }

        $model->forceFill(['status' => 'open', 'closed_by' => null, 'closed_at' => null])->save();
        $this->recordEvent($date, 'period.reopened', $user, $reason);

        return $model;
    }

    public function isClosed(string $date): bool
    {
        $period = Carbon::parse($date)->startOfMonth()->toDateString();

        return AccountingPeriod::query()
            ->where('business_id', TenantContext::businessId())
            ->whereDate('period', $period)
            ->where('status', 'closed')
            ->exists();
    }

    private function queryChecks(string $date): \Illuminate\Database\Eloquent\Builder
    {
        return AccountingPeriodCheck::query()
            ->where('business_id', TenantContext::businessId())
            ->whereDate('period', $date);
    }

    private function seedChecks(string $date): Collection
    {
        $existing = $this->queryChecks($date)->get()->keyBy('code');

        foreach (self::CHECKS as $check) {
            if ($existing->has($check['code'])) {
                continue;
            }
            AccountingPeriodCheck::create([
                'business_id' => TenantContext::businessId(),
                'period' => $date,
                'code' => $check['code'],
                'title' => $check['title'],
                'description' => $check['description'],
                'is_mandatory' => true,
            ]);
        }

        return $this->queryChecks($date)->orderBy('id')->get();
    }

    private function snapshotFor(string $date): array
    {
        $end = Carbon::parse($date)->endOfMonth()->toDateString();
        $journal = app(JournalService::class);
        $trial = $journal->trialBalance(null, $end);
        $balance = $journal->balanceSheet($end);

        return [
            'captured_at' => now()->toIso8601String(),
            'through' => $end,
            'total_debit' => $trial['total_debit'],
            'total_credit' => $trial['total_credit'],
            'trial_balance_balanced' => $trial['balanced'],
            'total_assets' => $balance['total_assets'],
            'total_liabilities' => $balance['total_liabilities'],
            'total_equity' => $balance['total_equity'],
            'balance_sheet_balanced' => $balance['balanced'],
            'journal_entries' => JournalEntry::query()->whereDate('entry_date', '<=', $end)->count(),
        ];
    }

    private function recordEvent(
        string $period,
        string $event,
        User $actor,
        ?string $notes = null,
        ?array $metadata = null,
    ): void {
        AccountingPeriodEvent::create([
            'business_id' => TenantContext::businessId(),
            'period' => $period,
            'event' => $event,
            'actor_id' => $actor->id,
            'notes' => $notes,
            'metadata' => $metadata,
        ]);

        AuditLog::record('accounting_period.'.$event, 'accounting_period', null, [
            'period' => $period,
            'notes' => $notes,
        ]);
    }

    private function bankReconciliationSatisfied(string $date): bool
    {
        $start = Carbon::parse($date)->startOfMonth()->toDateString();
        $end = Carbon::parse($date)->endOfMonth()->toDateString();
        $accountIds = BankAccount::query()
            ->where('business_id', TenantContext::businessId())
            ->where('status', 'active')
            ->pluck('id');

        if ($accountIds->isEmpty()) {
            return true;
        }

        return BankReconciliation::query()
            ->where('business_id', TenantContext::businessId())
            ->whereIn('bank_account_id', $accountIds)
            ->whereDate('reconciliation_date', '>=', $start)
            ->whereDate('reconciliation_date', '<=', $end)
            ->distinct('bank_account_id')
            ->count('bank_account_id') >= $accountIds->count();
    }

    private function normalize(string $period): string
    {
        try {
            return Carbon::parse($period)->startOfMonth()->toDateString();
        } catch (\Throwable) {
            throw new ApiException('INVALID_PERIOD', 'The period must be a valid month.', 422);
        }
    }
}
