<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\CustomerVirtualLedger;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use App\Models\User;

/**
 * Purely virtual customer ledger documents. Selected debit/credit lines are
 * snapshotted into a printable document; customer_transactions are never read
 * for writing or modified by this service.
 */
final class CustomerVirtualLedgerService
{
    public function list(array $filters = [], int $perPage = 15): LengthAwarePaginator
    {
        $query = CustomerVirtualLedger::query();
        TenantContext::scopeToBranch($query);

        return $query
            ->with(['customer', 'branch', 'creator'])
            ->when(! empty($filters['customer_id']), fn (Builder $q) => $q->where('customer_id', (int) $filters['customer_id']))
            ->when(! empty($filters['from']), fn (Builder $q) => $q->whereDate('created_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn (Builder $q) => $q->whereDate('created_at', '<=', $filters['to']))
            ->when(! empty($filters['search']), function (Builder $q) use ($filters) {
                $term = '%'.$filters['search'].'%';
                $q->where(fn (Builder $inner) => $inner->where('reference', 'like', $term)
                    ->orWhere('title', 'like', $term)
                    ->orWhereHas('customer', fn (Builder $c) => $c->where('name', 'like', $term)));
            })
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function create(User $user, array $data): CustomerVirtualLedger
    {
        $customer = Customer::query()->findOrFail((int) $data['customer_id']);
        $businessId = TenantContext::businessId() ?? (int) $customer->business_id;
        if ((int) $customer->business_id !== $businessId) {
            throw new ApiException('INVALID_CUSTOMER', 'This customer does not belong to your business.', 422);
        }

        $rawLines = $data['lines'] ?? [];
        if (! is_array($rawLines) || $rawLines === []) {
            throw new ApiException('EMPTY_VIRTUAL_LEDGER', 'Select or enter at least one debit/credit line.', 422);
        }

        $lines = [];
        $balance = 0.0;
        $totalDebit = 0.0;
        $totalCredit = 0.0;

        foreach ($rawLines as $line) {
            if (! is_array($line)) {
                throw new ApiException('INVALID_LINE', 'Invalid virtual ledger line.', 422);
            }
            $debit = round((float) ($line['debit'] ?? 0), 2);
            $credit = round((float) ($line['credit'] ?? 0), 2);
            if ($debit < 0 || $credit < 0 || ($debit <= 0 && $credit <= 0)) {
                throw new ApiException('INVALID_LINE', 'Each line needs a positive debit or credit amount.', 422);
            }

            $balance = round($balance + $credit - $debit, 2);
            $totalDebit = round($totalDebit + $debit, 2);
            $totalCredit = round($totalCredit + $credit, 2);
            $lines[] = [
                'source_type' => ($line['source_type'] ?? 'manual') === 'ledger' ? 'ledger' : 'manual',
                'source_id' => isset($line['source_id']) ? (int) $line['source_id'] : null,
                'date' => (string) ($line['date'] ?? now()->toDateString()),
                'type' => trim((string) ($line['type'] ?? ($debit > 0 ? 'debit' : 'credit'))),
                'reference' => $line['reference'] ?? null,
                'description' => trim((string) ($line['description'] ?? '')),
                'debit' => $debit,
                'credit' => $credit,
                'balance_after' => $balance,
            ];
        }

        $balanceType = $balance < 0 ? 'receivable' : ($balance > 0 ? 'deposit' : 'settled');
        $branchId = TenantContext::branchId();

        return DB::transaction(function () use ($user, $customer, $businessId, $branchId, $data, $lines, $balance, $totalDebit, $totalCredit, $balanceType) {
            $ledger = CustomerVirtualLedger::create([
                'business_id' => $businessId,
                'branch_id' => $branchId,
                'customer_id' => (int) $customer->id,
                'reference' => ReferenceGenerator::make('VLED'),
                'title' => $data['title'] ?? null,
                'notes' => $data['notes'] ?? null,
                'opening_balance' => 0,
                'total_debit' => $totalDebit,
                'total_credit' => $totalCredit,
                'closing_balance' => $balance,
                'balance_type' => $balanceType,
                'lines' => $lines,
                'created_by' => $user->id,
            ]);

            AuditLog::record('customer.virtual_ledger_created', 'customer_virtual_ledger', (int) $ledger->id, [
                'reference' => $ledger->reference,
                'customer' => $customer->name,
                'lines' => count($lines),
                'closing_balance' => $balance,
                'balance_type' => $balanceType,
            ]);

            return $ledger->load(['customer', 'branch', 'creator']);
        });
    }

    public function delete(CustomerVirtualLedger $ledger): void
    {
        DB::transaction(function () use ($ledger) {
            AuditLog::record('customer.virtual_ledger_deleted', 'customer_virtual_ledger', (int) $ledger->id, [
                'reference' => $ledger->reference,
                'customer_id' => (int) $ledger->customer_id,
            ]);
            $ledger->delete();
        });
    }
}
