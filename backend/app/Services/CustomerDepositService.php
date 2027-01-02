<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\CustomerDeposit;
use App\Models\CustomerDepositLedgerEntry;
use App\Models\CustomerSession;
use App\Models\CustomerSessionItem;
use App\Models\CustomerTransaction;
use App\Models\Sale;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class CustomerDepositService
{
    public function __construct(
        private readonly CustomerReceiptService $receipts,
        private readonly CustomerLedgerService $ledger,
        private readonly AccountingService $accounting,
        private readonly JournalService $journal,
    ) {
    }

    public function create(User $user, array $data): CustomerDeposit
    {
        $customer = Customer::query()->findOrFail((int) $data['customer_id']);
        $branchId = isset($data['branch_id']) ? (int) $data['branch_id'] : TenantContext::branchId();
        $session = $this->resolveSession($customer, $data, $branchId);
        $amount = round((float) ($data['amount'] ?? 0), 2);
        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'Deposit amount must be greater than zero.', 422);
        }
        $method = trim((string) ($data['method'] ?? 'cash')) ?: 'cash';

        return DB::transaction(function () use ($user, $customer, $branchId, $session, $amount, $method, $data) {
            $deposit = CustomerDeposit::create([
                'business_id' => TenantContext::businessId() ?? (int) $customer->business_id,
                'branch_id' => $branchId,
                'customer_id' => $customer->id,
                'opened_session_id' => $session->id,
                'reference' => ReferenceGenerator::make('CDEP'),
                'amount' => $amount,
                'available_balance' => $amount,
                'total_deducted' => 0,
                'total_refunded' => 0,
                'status' => 'active',
                'method' => $method,
                'notes' => $data['notes'] ?? null,
                'created_by' => $user->id,
            ]);

            $receipt = $this->receipts->forDeposit($deposit, $amount, 'deposit', $user);

            CustomerDepositLedgerEntry::create([
                'business_id' => (int) $deposit->business_id,
                'customer_deposit_id' => $deposit->id,
                'customer_id' => $customer->id,
                'customer_session_id' => $session->id,
                'type' => 'deposit',
                'amount' => $amount,
                'balance_after' => $amount,
                'reference' => $receipt->reference,
                'receipt_id' => $receipt->id,
                'description' => 'Deposit received',
                'created_by' => $user->id,
                'happened_at' => now(),
            ]);

            // Credit entry on the customer's ledger (prepaid funds; AR balance unchanged).
            $this->ledger->postTransaction($customer, [
                'customer_session_id' => $session->id,
                'type' => 'deposit',
                'description' => 'Deposit received ('.$deposit->reference.')',
                'debit' => 0,
                'credit' => $amount,
                'reference' => $receipt->reference,
                'created_by' => $user->id,
            ]);

            CustomerSessionItem::query()->firstOrCreate(
                ['source_type' => 'deposit', 'source_id' => $deposit->id],
                [
                    'business_id' => (int) $deposit->business_id,
                    'branch_id' => $deposit->branch_id,
                    'customer_session_id' => $session->id,
                    'transaction_type' => 'deposit',
                    'amount' => round($amount, 2),
                    'currency' => null,
                    'attached_by' => $user->id,
                    'attached_at' => now(),
                ],
            );

            $this->postJournal('debit', 'asset', 'Cash', $receipt->reference, $amount, 'customer_deposit', (int) $deposit->id, $branchId, $user);
            $this->postJournal('credit', 'liability', 'Customer Deposits', $receipt->reference, $amount, 'customer_deposit_liability', (int) $deposit->id, $branchId, $user);

            AuditLog::record('customer.deposit_created', 'customer_deposit', (int) $deposit->id, [
                'reference' => $deposit->reference,
                'amount' => $amount,
                'session' => $session->reference,
                'receipt' => $receipt->reference,
            ]);

            return $deposit->load(['customer', 'branch', 'openedSession', 'ledgerEntries', 'receipts']);
        });
    }

    public function deduct(User $user, CustomerDeposit $deposit, array $data): CustomerDepositLedgerEntry
    {
        $amount = round((float) ($data['amount'] ?? 0), 2);
        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'Deduction amount must be greater than zero.', 422);
        }

        $session = $this->resolveSession($deposit->customer, $data, $deposit->branch_id === null ? null : (int) $deposit->branch_id);
        $saleId = isset($data['sale_id']) ? (int) $data['sale_id'] : null;
        if ($saleId !== null) {
            $sale = Sale::query()->findOrFail($saleId);
            if ((int) $sale->customer_id !== (int) $deposit->customer_id) {
                throw new ApiException('INVALID_SALE', 'The sale does not belong to this customer.', 422);
            }
            if (! \App\Services\CustomerSessionService::isApprovedSale($sale)) {
                throw new ApiException('INVALID_SALE', 'Only approved sales can be settled from a deposit.', 422);
            }
        }

        return DB::transaction(function () use ($user, $deposit, $session, $amount, $saleId, $data) {
            $locked = CustomerDeposit::query()->whereKey($deposit->id)->lockForUpdate()->firstOrFail();
            if ($amount > (float) $locked->available_balance + 0.001) {
                throw new ApiException(
                    'INSUFFICIENT_DEPOSIT',
                    sprintf('Only %s is available in deposit %s.', number_format((float) $locked->available_balance, 2), $locked->reference),
                    422,
                );
            }

            $balanceAfter = round((float) $locked->available_balance - $amount, 2);
            $locked->forceFill([
                'available_balance' => $balanceAfter,
                'total_deducted' => round((float) $locked->total_deducted + $amount, 2),
                'status' => $balanceAfter <= 0.001 ? 'depleted' : 'active',
            ])->save();

            $reference = ReferenceGenerator::make('CDED');
            $description = trim((string) ($data['description'] ?? ($saleId !== null ? 'Deposit applied to sale' : 'Deposit deduction')));

            $entry = CustomerDepositLedgerEntry::create([
                'business_id' => (int) $locked->business_id,
                'customer_deposit_id' => $locked->id,
                'customer_id' => $locked->customer_id,
                'customer_session_id' => $session->id,
                'type' => 'deduction',
                'amount' => -$amount,
                'balance_after' => $balanceAfter,
                'reference' => $reference,
                'sale_id' => $saleId,
                'description' => $description,
                'created_by' => $user->id,
                'happened_at' => now(),
            ]);

            $this->ledger->applyDepositDeduction(
                $locked->customer,
                $amount,
                $saleId,
                $session->id,
                $reference,
                $description.' ('.$locked->reference.')',
            );

            $branchId = $locked->branch_id === null ? null : (int) $locked->branch_id;
            $this->postJournal('debit', 'liability', 'Customer Deposits', $reference, $amount, 'customer_deposit_deduction', (int) $entry->id, $branchId, $user);
            $this->postJournal('credit', 'asset', 'Accounts Receivable', $reference, $amount, 'customer_deposit_deduction_ar', (int) $entry->id, $branchId, $user);

            AuditLog::record('customer.deposit_deducted', 'customer_deposit', (int) $locked->id, [
                'reference' => $locked->reference,
                'amount' => $amount,
                'session' => $session->reference,
                'sale_id' => $saleId,
            ]);

            return $entry->load(['deposit', 'session', 'creator']);
        });
    }

    /** Explicit POS checkout payment funded by a customer deposit (no AR charge). */
    public function applyToSale(User $user, CustomerDeposit $deposit, Sale $sale, ?\App\Models\Payment $payment = null): CustomerDepositLedgerEntry
    {
        $total = round((float) $sale->total, 2);
        if ($total <= 0 || (int) $sale->customer_id !== (int) $deposit->customer_id) {
            throw new ApiException('INVALID_SALE', 'This sale cannot be paid from the selected deposit.', 422);
        }

        return DB::transaction(function () use ($user, $deposit, $sale, $total, $payment) {
            $locked = CustomerDeposit::query()->whereKey($deposit->id)->lockForUpdate()->firstOrFail();
            if ($total > (float) $locked->available_balance + 0.001) {
                throw new ApiException('INSUFFICIENT_DEPOSIT', 'Deposit balance is not enough to cover this sale.', 422);
            }

            $balanceAfter = round((float) $locked->available_balance - $total, 2);
            $locked->forceFill([
                'available_balance' => $balanceAfter,
                'total_deducted' => round((float) $locked->total_deducted + $total, 2),
                'status' => $balanceAfter <= 0.001 ? 'depleted' : 'active',
            ])->save();

            $session = CustomerSessionService::openFor($locked->customer, $locked->branch_id === null ? null : (int) $locked->branch_id);
            $reference = ReferenceGenerator::make('CDED');
            $entry = CustomerDepositLedgerEntry::create([
                'business_id' => (int) $locked->business_id,
                'customer_deposit_id' => $locked->id,
                'customer_id' => $locked->customer_id,
                'customer_session_id' => $session?->id,
                'type' => 'deduction',
                'amount' => -$total,
                'balance_after' => $balanceAfter,
                'reference' => $reference,
                'sale_id' => $sale->id,
                'description' => 'Deposit applied to sale '.$sale->reference,
                'created_by' => $user->id,
                'happened_at' => now(),
            ]);


            $branchId = $locked->branch_id === null ? null : (int) $locked->branch_id;
            if ($payment !== null) {
                $salesAccount = $this->journal->accountByCode('4100');
                $depositAccount = $this->journal->accountByCode('2300')
                    ?? $this->journal->accountByCode('2100');
                if ($depositAccount !== null && $salesAccount !== null) {
                    $this->journal->postForSource(
                        $user,
                        'payment',
                        (int) $payment->id,
                        'Payment '.$payment->reference.' · Deposit applied to '.$sale->reference,
                        $sale->created_at?->toDateString() ?? now()->toDateString(),
                        $this->journal->accountLines($depositAccount, $salesAccount, $total, 'Deposit applied to '.$sale->reference),
                        $branchId,
                    );
                }
            } else {
                $this->postJournal('debit', 'liability', 'Customer Deposits', $reference, $total, 'customer_deposit_deduction', (int) $entry->id, $branchId, $user);
                $this->postJournal('credit', 'income', 'Sales', $reference, $total, 'customer_deposit_deduction_income', (int) $entry->id, $branchId, $user);
            }

            AuditLog::record('customer.deposit_applied', 'customer_deposit', (int) $locked->id, [
                'reference' => $locked->reference,
                'sale' => $sale->reference,
                'amount' => $total,
            ]);

            return $entry->load(['deposit', 'session', 'creator']);
        });
    }

    /** @return array{0: CustomerDepositLedgerEntry, 1: \App\Models\CustomerReceipt} */
    public function refund(User $user, CustomerDeposit $deposit, array $data): array
    {
        $amount = round((float) ($data['amount'] ?? 0), 2);
        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'Refund amount must be greater than zero.', 422);
        }

        return DB::transaction(function () use ($user, $deposit, $amount, $data) {
            $locked = CustomerDeposit::query()->whereKey($deposit->id)->lockForUpdate()->firstOrFail();
            if ($amount > (float) $locked->available_balance + 0.001) {
                throw new ApiException('INSUFFICIENT_DEPOSIT', 'Refund exceeds available deposit balance.', 422);
            }

            $session = $this->resolveSession($locked->customer, $data, $locked->branch_id === null ? null : (int) $locked->branch_id, false);
            $balanceAfter = round((float) $locked->available_balance - $amount, 2);
            $locked->forceFill([
                'available_balance' => $balanceAfter,
                'total_refunded' => round((float) $locked->total_refunded + $amount, 2),
                'status' => $balanceAfter <= 0.001 ? 'depleted' : 'active',
            ])->save();

            $receipt = $this->receipts->forDeposit($locked, $amount, 'refund', $user);

            $entry = CustomerDepositLedgerEntry::create([
                'business_id' => (int) $locked->business_id,
                'customer_deposit_id' => $locked->id,
                'customer_id' => $locked->customer_id,
                'customer_session_id' => $session?->id,
                'type' => 'refund',
                'amount' => -$amount,
                'balance_after' => $balanceAfter,
                'reference' => $receipt->reference,
                'receipt_id' => $receipt->id,
                'description' => trim((string) ($data['description'] ?? 'Deposit refunded to customer')),
                'created_by' => $user->id,
                'happened_at' => now(),
            ]);

            $this->ledger->postTransaction($locked->customer, [
                'customer_session_id' => $session?->id,
                'type' => 'deposit_refund',
                'description' => 'Deposit refunded ('.$locked->reference.')',
                'debit' => $amount,
                'credit' => 0,
                'reference' => $receipt->reference,
                'created_by' => $user->id,
            ]);

            $branchId = $locked->branch_id === null ? null : (int) $locked->branch_id;
            $this->postJournal('debit', 'liability', 'Customer Deposits', $receipt->reference, $amount, 'customer_deposit_refund', (int) $entry->id, $branchId, $user);
            $this->postJournal('credit', 'asset', 'Cash', $receipt->reference, $amount, 'customer_deposit_refund_cash', (int) $entry->id, $branchId, $user);

            AuditLog::record('customer.deposit_refunded', 'customer_deposit', (int) $locked->id, [
                'reference' => $locked->reference,
                'amount' => $amount,
                'receipt' => $receipt->reference,
            ]);

            return [$entry, $receipt];
        });
    }

    public function list(array $filters = [], int $perPage = 15): LengthAwarePaginator
    {
        $query = CustomerDeposit::query()
            ->with(['customer', 'branch', 'openedSession', 'creator']);
        TenantContext::scopeToBranch($query);

        return $query
            ->when(! empty($filters['customer_id']), fn (Builder $q) => $q->where('customer_id', (int) $filters['customer_id']))
            ->when(! empty($filters['branch_id']), fn (Builder $q) => $q->where('branch_id', (int) $filters['branch_id']))
            ->when(! empty($filters['opened_session_id']), fn (Builder $q) => $q->where('opened_session_id', (int) $filters['opened_session_id']))
            ->when(! empty($filters['customer_session_id']), fn (Builder $q) => $q->whereHas('ledgerEntries', fn (Builder $e) => $e->where('customer_session_id', (int) $filters['customer_session_id'])))
            ->when(! empty($filters['status']), fn (Builder $q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['search']), function (Builder $q) use ($filters) {
                $term = '%'.$filters['search'].'%';
                $q->where(fn (Builder $inner) => $inner->where('reference', 'like', $term)
                    ->orWhereHas('customer', fn (Builder $c) => $c->where('name', 'like', $term)));
            })
            ->when(! empty($filters['from']), fn (Builder $q) => $q->whereDate('created_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn (Builder $q) => $q->whereDate('created_at', '<=', $filters['to']))
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function ledger(array $filters = [], int $perPage = 20): LengthAwarePaginator
    {
        $query = CustomerDepositLedgerEntry::query()
            ->with(['deposit', 'customer', 'session', 'receipt', 'creator'])
            ->whereHas('deposit', fn (Builder $d) => TenantContext::scopeToBranch($d));

        return $query
            ->when(! empty($filters['customer_deposit_id']), fn (Builder $q) => $q->where('customer_deposit_id', (int) $filters['customer_deposit_id']))
            ->when(! empty($filters['customer_id']), fn (Builder $q) => $q->where('customer_id', (int) $filters['customer_id']))
            ->when(! empty($filters['customer_session_id']), fn (Builder $q) => $q->where('customer_session_id', (int) $filters['customer_session_id']))
            ->when(! empty($filters['type']), fn (Builder $q) => $q->where('type', $filters['type']))
            ->when(! empty($filters['from']), fn (Builder $q) => $q->whereDate('happened_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn (Builder $q) => $q->whereDate('happened_at', '<=', $filters['to']))
            ->orderByDesc('happened_at')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    /**
     * Deposit balance attributable to a single customer session, calculated from
     * the deposit ledger entries recorded against that session. This attributes
     * deductions and refunds to the session in which they happened, even when the
     * deposit itself was opened in an earlier session.
     *
     * @return array<string, float>
     */
    public function sessionSummary(int $sessionId, ?int $customerId = null): array
    {
        $query = CustomerDepositLedgerEntry::query()
            ->where('customer_session_id', $sessionId)
            ->when($customerId !== null, fn (Builder $q) => $q->where('customer_id', $customerId));

        $depositEntries = (clone $query)->where('type', 'deposit')->where('amount', '>', 0);
        $deposited = round((float) (clone $depositEntries)->sum('amount'), 2);
        $depositCount = (int) (clone $depositEntries)->count();
        $deducted = round(abs((float) (clone $query)->where('type', 'deduction')->where('amount', '<', 0)->sum('amount')), 2);
        $refunded = round(abs((float) (clone $query)->where('type', '!=', 'deduction')->where('amount', '<', 0)->sum('amount')), 2);

        return [
            'total_deposited' => $deposited,
            'deposit_count' => $depositCount,
            'total_deducted' => $deducted,
            'total_refunded' => $refunded,
            'available_balance' => round($deposited - $deducted - $refunded, 2),
        ];
    }

    /** @return array<string, float|int> */
    public function summary(array $filters = []): array
    {
        $query = CustomerDeposit::query();
        TenantContext::scopeToBranch($query);
        $query->when(! empty($filters['customer_id']), fn (Builder $q) => $q->where('customer_id', (int) $filters['customer_id']))
            ->when(! empty($filters['branch_id']), fn (Builder $q) => $q->where('branch_id', (int) $filters['branch_id']))
            ->when(! empty($filters['opened_session_id']), fn (Builder $q) => $q->where('opened_session_id', (int) $filters['opened_session_id']));

        return [
            'total_deposits' => (int) $query->count(),
            'active_deposits' => (int) (clone $query)->where('status', 'active')->count(),
            'total_deposited' => round((float) (clone $query)->sum('amount'), 2),
            'total_deducted' => round((float) (clone $query)->sum('total_deducted'), 2),
            'total_refunded' => round((float) (clone $query)->sum('total_refunded'), 2),
            'available_balance' => round((float) (clone $query)->sum('available_balance'), 2),
        ];
    }

    public function receipt(User $user, CustomerDeposit $deposit): \App\Models\CustomerReceipt
    {
        $deposit->loadMissing(['receipts', 'customer', 'openedSession']);
        $existing = $deposit->receipts->firstWhere('type', 'deposit');
        if ($existing) {
            return $existing;
        }

        return DB::transaction(function () use ($user, $deposit) {
            $locked = CustomerDeposit::query()->whereKey($deposit->id)->lockForUpdate()->firstOrFail();
            $locked->loadMissing(['receipts', 'customer', 'openedSession']);
            $existing = $locked->receipts->firstWhere('type', 'deposit');
            if ($existing) {
                return $existing;
            }

            return $this->receipts->forDeposit($locked, (float) $locked->amount, 'deposit', $user);
        });
    }

    private function resolveSession(
        Customer $customer,
        array $data,
        ?int $branchId = null,
        bool $required = true,
    ): ?CustomerSession {
        if (! empty($data['customer_session_id'])) {
            $session = CustomerSession::query()->find((int) $data['customer_session_id']);
            if ($session === null || (int) $session->customer_id !== (int) $customer->id || $session->status !== 'open') {
                throw new ApiException('INVALID_SESSION', 'Select an open session belonging to this customer.', 422);
            }
            if ($branchId !== null && $session->branch_id !== null && (int) $session->branch_id !== $branchId) {
                throw new ApiException('INVALID_SESSION', 'The selected session belongs to another branch.', 422);
            }

            return $session;
        }

        return $required ? $this->assertOpenSession($customer, $branchId)
            : CustomerSessionService::openFor($customer, $branchId);
    }

    private function assertOpenSession(Customer $customer, ?int $branchId = null): CustomerSession
    {
        $session = CustomerSessionService::openFor($customer, $branchId);
        if ($session === null && $branchId !== null) {
            $session = CustomerSessionService::openFor($customer, null);
        }
        if ($session === null) {
            $session = CustomerSession::query()
                ->where('customer_id', $customer->id)
                ->where('status', 'open')
                ->orderByDesc('id')
                ->first();
        }
        if ($session === null) {
            throw new ApiException(
                'NO_OPEN_SESSION',
                'Open a customer session before recording or deducting a deposit.',
                422,
            );
        }

        return $session;
    }

    private function postJournal(
        string $direction,
        string $accountType,
        string $category,
        string $reference,
        float $amount,
        string $sourceType,
        int $sourceId,
        ?int $branchId,
        User $user,
    ): void {
        $this->accounting->postOnce(
            $direction,
            $accountType,
            $category,
            $reference,
            $amount,
            $sourceType,
            $sourceId,
            $branchId,
            $user->id,
        );
    }
}
