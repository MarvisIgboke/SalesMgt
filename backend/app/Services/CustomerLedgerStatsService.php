<?php

namespace App\Services;

use App\Models\CustomerTransaction;
use App\Support\TenantContext;
use Illuminate\Database\Eloquent\Builder;

/**
 * Shared ledger-based stat rules for the entire customers module:
 * - Total Credit      = sum of all deposits and payments (ledger credits)
 * - Total Debit       = sum of all sales, refunds and charges (ledger debits)
 * - Total Receivable  = total value where the current customer ledger balance is negative
 * - Total Deposits    = total value where the current customer ledger balance is positive
 *
 * Sign convention: balance_after = previous + credit - debit, so a positive
 * balance is a Deposit and a negative balance is a Receivable.
 */
final class CustomerLedgerStatsService
{
    /** @return array{total_credit: float, total_debit: float, total_receivable: float, total_deposits: float} */
    public function stats(?int $customerId = null, ?int $branchId = null, ?string $from = null, ?string $to = null): array
    {
        $base = $this->query($customerId, $branchId, $from, $to);
        $totalCredit = round((float) (clone $base)->sum('credit'), 2);
        $totalDebit = round((float) (clone $base)->sum('debit'), 2);

        // Current balances are cumulative (not date-windowed), scoped by customer/branch.
        $balanceQuery = CustomerTransaction::query()
            ->where('business_id', TenantContext::businessId())
            ->when($customerId !== null, fn (Builder $q) => $q->where('customer_id', $customerId))
            ->when($branchId !== null, fn (Builder $q) => $q->whereHas('session', fn ($s) => $s->where('branch_id', $branchId)))
            ->orderByDesc('id');

        $latestBalances = $balanceQuery->get(['customer_id', 'balance_after'])->unique('customer_id');
        $receivable = 0.0;
        $deposits = 0.0;
        foreach ($latestBalances as $row) {
            $balance = (float) $row->balance_after;
            if ($balance < 0) {
                $receivable += abs($balance);
            } elseif ($balance > 0) {
                $deposits += $balance;
            }
        }

        return [
            'total_credit' => $totalCredit,
            'total_debit' => $totalDebit,
            'total_receivable' => round($receivable, 2),
            'total_deposits' => round($deposits, 2),
        ];
    }

    private function query(?int $customerId, ?int $branchId, ?string $from, ?string $to): Builder
    {
        return CustomerTransaction::query()
            ->where('business_id', TenantContext::businessId())
            ->when($customerId !== null, fn (Builder $q) => $q->where('customer_id', $customerId))
            ->when($branchId !== null, fn (Builder $q) => $q->whereHas('session', fn ($s) => $s->where('branch_id', $branchId)))
            ->when($from !== null, fn (Builder $q) => $q->whereDate('created_at', '>=', $from))
            ->when($to !== null, fn (Builder $q) => $q->whereDate('created_at', '<=', $to));
    }
}
