<?php

namespace App\Services;

use App\Models\AccountingEntry;
use App\Models\Expense;
use App\Models\Income;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;

class AccountingService
{
    public function postOnce(
        string $direction,
        string $accountType,
        ?string $category,
        string $reference,
        float $amount,
        string $sourceType,
        int $sourceId,
        ?int $branchId,
        ?int $userId,
        ?Carbon $date = null,
    ): AccountingEntry {
        $existing = AccountingEntry::query()
            ->where('source_type', $sourceType)
            ->where('source_id', $sourceId)
            ->where('direction', $direction)
            ->first();

        if ($existing !== null) {
            return $existing;
        }

        return AccountingEntry::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => $branchId,
            'entry_date' => ($date ?? now())->toDateString(),
            'direction' => $direction,
            'account_type' => $accountType,
            'category' => $category,
            'reference' => $reference,
            'amount' => round($amount, 2),
            'source_type' => $sourceType,
            'source_id' => $sourceId,
            'created_by' => $userId,
        ]);
    }

    public function reverse(string $sourceType, int $sourceId): void
    {
        $entry = AccountingEntry::query()
            ->where('source_type', $sourceType)
            ->where('source_id', $sourceId)
            ->first();

        if ($entry === null) {
            return;
        }

        AccountingEntry::create([
            'business_id' => $entry->business_id,
            'branch_id' => $entry->branch_id,
            'entry_date' => now()->toDateString(),
            'direction' => $entry->direction === 'credit' ? 'debit' : 'credit',
            'account_type' => $entry->account_type,
            'category' => $entry->category,
            'reference' => 'REV-'.$entry->reference,
            'amount' => (float) $entry->amount,
            'source_type' => 'reversal',
            'source_id' => (int) $entry->id,
            'created_by' => $entry->created_by,
        ]);
    }

    public function summary(?Carbon $from, ?Carbon $to, ?int $branchId): array
    {
        $query = AccountingEntry::query()
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId));

        if ($from !== null) {
            $query->where('entry_date', '>=', $from->toDateString());
        }
        if ($to !== null) {
            $query->where('entry_date', '<=', $to->toDateString());
        }

        $entries = $query->get();
        $income = (float) $entries->where('direction', 'credit')->sum('amount');
        $expense = (float) $entries->where('direction', 'debit')->sum('amount');

        $byCategory = $entries->groupBy('category')->map(function ($rows, $category) {
            return [
                'category' => $category ?? 'Uncategorised',
                'income' => round((float) $rows->where('direction', 'credit')->sum('amount'), 2),
                'expense' => round((float) $rows->where('direction', 'debit')->sum('amount'), 2),
                'net' => round((float) $rows->where('direction', 'credit')->sum('amount') - (float) $rows->where('direction', 'debit')->sum('amount'), 2),
            ];
        })->sortByDesc('net')->values()->all();

        $monthly = $entries->groupBy(fn ($entry) => $entry->entry_date->format('Y-m'))->map(function ($rows, $month) {
            return [
                'month' => $month,
                'income' => round((float) $rows->where('direction', 'credit')->sum('amount'), 2),
                'expense' => round((float) $rows->where('direction', 'debit')->sum('amount'), 2),
                'net' => round((float) $rows->where('direction', 'credit')->sum('amount') - (float) $rows->where('direction', 'debit')->sum('amount'), 2),
            ];
        })->sortBy('month')->values()->all();

        $salaries = (float) $entries->where('category', 'Salaries')->where('direction', 'debit')->sum('amount');

        return [
            'income' => round($income, 2),
            'expense' => round($expense, 2),
            'net_profit' => round($income - $expense, 2),
            'margin_pct' => $income > 0 ? round(($income - $expense) / $income * 100, 1) : 0,
            'salaries' => round($salaries, 2),
            'entries' => $entries->count(),
            'by_category' => $byCategory,
            'monthly' => $monthly,
        ];
    }
}
