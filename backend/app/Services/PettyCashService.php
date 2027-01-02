<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Account;
use App\Models\AuditLog;
use App\Models\PettyCashAccount;
use App\Models\PettyCashReconciliation;
use App\Models\PettyCashTransaction;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;

class PettyCashService
{
    public function __construct(private readonly JournalService $journal)
    {
    }

    public function accounts(): array
    {
        $query = PettyCashAccount::query();
        TenantContext::scopeToBranchOrShared($query);

        return $query
            ->with('custodian')
            ->orderBy('code')
            ->get()
            ->map(fn (PettyCashAccount $account) => $account->present(true))
            ->all();
    }

    public function createAccount(User $user, array $data): PettyCashAccount
    {
        $account = PettyCashAccount::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => isset($data['branch_id']) ? (int) $data['branch_id'] : null,
            'code' => $data['code'],
            'name' => $data['name'],
            'custodian_id' => isset($data['custodian_id']) ? (int) $data['custodian_id'] : null,
            'opening_balance' => round((float) ($data['opening_balance'] ?? 0), 2),
            'float_limit' => isset($data['float_limit']) ? round((float) $data['float_limit'], 2) : null,
            'status' => 'active',
        ]);

        AuditLog::record('petty_cash.account_created', 'petty_cash_account', (int) $account->id, [
            'code' => $account->code,
        ]);

        return $account->load('custodian');
    }

    public function updateAccount(User $user, PettyCashAccount $account, array $data): PettyCashAccount
    {
        $account->fill(array_filter([
            'name' => $data['name'] ?? null,
            'custodian_id' => array_key_exists('custodian_id', $data)
                ? ($data['custodian_id'] === null ? null : (int) $data['custodian_id'])
                : null,
            'float_limit' => array_key_exists('float_limit', $data)
                ? ($data['float_limit'] === null ? null : round((float) $data['float_limit'], 2))
                : null,
            'status' => $data['status'] ?? null,
        ], fn ($value) => $value !== null))->save();

        AuditLog::record('petty_cash.account_updated', 'petty_cash_account', (int) $account->id, $data);

        return $account->load('custodian');
    }

    public function transactions(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        $query = PettyCashTransaction::query();
        TenantContext::scopeToBranch($query);

        return $query
            ->with(['account', 'creator'])
            ->when(! empty($filters['account_id']), fn ($q) => $q->where('petty_cash_account_id', (int) $filters['account_id']))
            ->when(! empty($filters['type']), fn ($q) => $q->where('type', $filters['type']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('transaction_date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('transaction_date', '<=', $filters['to']))
            ->orderByDesc('transaction_date')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function topUp(User $user, PettyCashAccount $account, array $data): PettyCashTransaction
    {
        $amount = round((float) ($data['amount'] ?? 0), 2);
        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'The amount must be greater than zero.', 422);
        }
        abort_unless($account->status === 'active', 422, 'This petty cash float is inactive.');

        if ($account->float_limit !== null && $account->balance() + $amount > (float) $account->float_limit) {
            throw new ApiException('FLOAT_LIMIT_EXCEEDED', 'This top-up would exceed the float limit.', 422);
        }

        return DB::transaction(function () use ($user, $account, $data, $amount) {
            $transaction = $this->createTransaction($account, 'topup', $amount, $data, $user);

            $petty = $this->journal->accountByCode('1150');
            $cash = $this->journal->accountByCode('1100');
            if ($petty !== null && $cash !== null) {
                $this->postJournal($user, 'petty_cash_topup', $transaction, $petty, $cash);
            }

            AuditLog::record('petty_cash.topup', 'petty_cash_account', (int) $account->id, [
                'reference' => $transaction->reference,
                'amount' => $amount,
            ]);

            return $transaction->load(['account', 'creator']);
        });
    }

    public function disburse(User $user, PettyCashAccount $account, array $data): PettyCashTransaction
    {
        $amount = round((float) ($data['amount'] ?? 0), 2);
        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'The amount must be greater than zero.', 422);
        }
        abort_unless($account->status === 'active', 422, 'This petty cash float is inactive.');

        if ($account->balance() < $amount) {
            throw new ApiException(
                'INSUFFICIENT_FLOAT',
                sprintf('Only %s is available in this float.', number_format($account->balance(), 2)),
                422,
            );
        }

        return DB::transaction(function () use ($user, $account, $data, $amount) {
            $transaction = $this->createTransaction($account, 'disbursement', $amount, $data, $user);

            $petty = $this->journal->accountByCode('1150');
            $expense = $this->journal->expenseAccount($data['category'] ?? null);
            if ($petty !== null && $expense !== null) {
                $this->postJournal($user, 'petty_cash_disbursement', $transaction, $expense, $petty);
            }

            AuditLog::record('petty_cash.disbursement', 'petty_cash_account', (int) $account->id, [
                'reference' => $transaction->reference,
                'amount' => $amount,
                'payee' => $data['payee'] ?? null,
            ]);

            return $transaction->load(['account', 'creator']);
        });
    }

    public function reconcile(User $user, PettyCashAccount $account, array $data): PettyCashReconciliation
    {
        $counted = round((float) ($data['counted_amount'] ?? 0), 2);
        $system = $account->balance();

        $record = PettyCashReconciliation::create([
            'business_id' => TenantContext::businessId(),
            'petty_cash_account_id' => $account->id,
            'reconciliation_date' => $data['date'] ?? now()->toDateString(),
            'counted_amount' => $counted,
            'system_amount' => $system,
            'variance' => round($counted - $system, 2),
            'notes' => $data['notes'] ?? null,
            'reconciled_by' => $user->id,
        ]);

        AuditLog::record('petty_cash.reconciled', 'petty_cash_account', (int) $account->id, [
            'counted_amount' => $counted,
            'system_amount' => $system,
            'variance' => $record->variance,
        ]);

        return $record->load(['account', 'reconciler']);
    }

    public function reconciliations(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        return PettyCashReconciliation::query()
            ->with(['account', 'reconciler'])
            ->when(! empty($filters['account_id']), fn ($q) => $q->where('petty_cash_account_id', (int) $filters['account_id']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('reconciliation_date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('reconciliation_date', '<=', $filters['to']))
            ->orderByDesc('reconciliation_date')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function statement(PettyCashAccount $account, ?string $from = null, ?string $to = null): array
    {
        $transactions = PettyCashTransaction::query()
            ->with('creator')
            ->where('petty_cash_account_id', $account->id)
            ->when($from !== null, fn ($q) => $q->whereDate('transaction_date', '>=', $from))
            ->when($to !== null, fn ($q) => $q->whereDate('transaction_date', '<=', $to))
            ->orderBy('transaction_date')
            ->orderBy('id')
            ->get();

        $balance = (float) $account->opening_balance;
        $rows = $transactions->map(function (PettyCashTransaction $transaction) use (&$balance) {
            $balance += $transaction->type === 'topup'
                ? (float) $transaction->amount
                : -(float) $transaction->amount;

            return array_merge($transaction->present(), ['balance' => round($balance, 2)]);
        })->all();

        return [
            'account' => $account->present(),
            'from' => $from,
            'to' => $to,
            'rows' => $rows,
            'opening_balance' => round((float) $account->opening_balance, 2),
            'total_topups' => round((float) $transactions->where('type', 'topup')->sum('amount'), 2),
            'total_spend' => round((float) $transactions->where('type', 'disbursement')->sum('amount'), 2),
            'closing_balance' => round($balance, 2),
        ];
    }

    private function createTransaction(
        PettyCashAccount $account,
        string $type,
        float $amount,
        array $data,
        User $user,
    ): PettyCashTransaction {
        return PettyCashTransaction::create([
            'business_id' => TenantContext::businessId(),
            'petty_cash_account_id' => $account->id,
            'reference' => ReferenceGenerator::make('PC'),
            'type' => $type,
            'transaction_date' => $data['date'] ?? now()->toDateString(),
            'amount' => $amount,
            'category' => $data['category'] ?? null,
            'payee' => $data['payee'] ?? null,
            'description' => $data['description'] ?? null,
            'receipt_path' => $data['receipt_path'] ?? null,
            'created_by' => $user->id,
        ]);
    }

    private function postJournal(
        User $user,
        string $sourceType,
        PettyCashTransaction $transaction,
        Account $debit,
        Account $credit,
    ): void {
        $this->journal->postForSource(
            $user,
            $sourceType,
            (int) $transaction->id,
            ucfirst(str_replace('_', ' ', $sourceType)).' '.$transaction->reference,
            $transaction->transaction_date->toDateString(),
            $this->journal->accountLines($debit, $credit, (float) $transaction->amount, $transaction->description),
            $transaction->account->branch_id,
        );
    }
}
