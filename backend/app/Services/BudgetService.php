<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Account;
use App\Models\AccountingBudget;
use App\Models\AuditLog;
use App\Models\JournalLine;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;

class BudgetService
{
    /** Months that have at least one budget, newest first. */
    public function periods(): array
    {
        return AccountingBudget::query()
            ->select('period')
            ->where('business_id', TenantContext::businessId())
            ->distinct()
            ->orderByDesc('period')
            ->pluck('period')
            ->map(fn ($period) => Carbon::parse($period)->toDateString())
            ->all();
    }

    public function upsert(User $user, string $period, int $accountId, float $amount, ?string $notes = null): AccountingBudget
    {
        $date = $this->normalize($period);
        Account::query()->findOrFail($accountId);

        $budget = AccountingBudget::query()
            ->where('business_id', TenantContext::businessId())
            ->whereDate('period', $date)
            ->where('account_id', $accountId)
            ->first();

        if ($budget === null) {
            $budget = AccountingBudget::create([
                'business_id' => TenantContext::businessId(),
                'period' => $date,
                'account_id' => $accountId,
                'amount' => round($amount, 2),
                'notes' => $notes,
                'created_by' => $user->id,
            ]);
        } else {
            $budget->forceFill(['amount' => round($amount, 2), 'notes' => $notes])->save();
        }

        AuditLog::record('budget.saved', 'accounting_budget', (int) $budget->id, [
            'period' => $date,
            'amount' => round($amount, 2),
        ]);

        return $budget->load('account');
    }

    public function remove(AccountingBudget $budget): void
    {
        AuditLog::record('budget.removed', 'accounting_budget', (int) $budget->id, []);
        $budget->delete();
    }

    public function report(string $period): array
    {
        $start = $this->normalize($period);
        $end = Carbon::parse($start)->endOfMonth()->toDateString();

        $budgets = AccountingBudget::query()
            ->with('account')
            ->where('business_id', TenantContext::businessId())
            ->whereDate('period', $start)
            ->get()
            ->keyBy('account_id');

        $actuals = JournalLine::query()
            ->whereHas('entry', fn ($q) => $q->whereDate('entry_date', '>=', $start)
                ->whereDate('entry_date', '<=', $end))
            ->selectRaw('account_id, SUM(debit) as debit, SUM(credit) as credit')
            ->groupBy('account_id')
            ->get()
            ->keyBy('account_id');

        $accountIds = $budgets->keys()->merge($actuals->keys())->unique();
        $rows = [];

        foreach ($accountIds as $accountId) {
            $budget = $budgets->get($accountId);
            $account = $budget?->account ?? Account::query()->find($accountId);
            // Budgets govern the P&L; balance-sheet movements are excluded.
            if ($account === null || ! in_array($account->type, ['income', 'expense'], true)) {
                continue;
            }

            $entry = $actuals->get($accountId);
            $sign = in_array($account->type, ['asset', 'expense'], true) ? 1 : -1;
            $actual = round(((float) ($entry?->debit ?? 0) - (float) ($entry?->credit ?? 0)) * $sign, 2);
            $amount = $budget === null ? 0.0 : round((float) $budget->amount, 2);
            $variance = round($actual - $amount, 2);

            $favourable = null;
            if (in_array($account->type, ['income', 'expense'], true)) {
                $favourable = $account->type === 'income' ? $variance >= 0 : $variance <= 0;
            }

            $rows[] = [
                'account_id' => (int) $accountId,
                'code' => $account->code,
                'account' => $account->name,
                'type' => $account->type,
                'budget' => $amount,
                'actual' => $actual,
                'variance' => $variance,
                'variance_pct' => $amount != 0 ? round($variance / $amount * 100, 2) : null,
                'favourable' => $favourable,
                'has_budget' => $budget !== null,
                'budget_id' => $budget === null ? null : (int) $budget->id,
                'notes' => $budget?->notes,
            ];
        }

        usort($rows, fn ($a, $b) => strcmp($a['code'], $b['code']));

        $totalBudget = round(array_sum(array_column($rows, 'budget')), 2);
        $totalActual = round(array_sum(array_column($rows, 'actual')), 2);

        return [
            'period' => $start,
            'period_end' => $end,
            'rows' => $rows,
            'total_budget' => $totalBudget,
            'total_actual' => $totalActual,
            'total_variance' => round($totalActual - $totalBudget, 2),
            'favourable_count' => count(array_filter($rows, fn ($row) => $row['favourable'] === true)),
            'unfavourable_count' => count(array_filter($rows, fn ($row) => $row['favourable'] === false)),
        ];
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
