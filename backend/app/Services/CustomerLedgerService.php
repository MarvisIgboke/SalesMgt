<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\BusinessSetting;
use App\Models\Customer;
use App\Models\CustomerAccount;
use App\Models\CustomerInvoice;
use App\Models\CustomerPayment;
use App\Models\CustomerSession;
use App\Models\CustomerSessionItem;
use App\Models\CustomerTransaction;
use App\Models\Notification;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class CustomerLedgerService
{
    public function __construct(private readonly CustomerReceiptService $receipts)
    {
    }

    public function account(Customer $customer): CustomerAccount
    {
        return CustomerAccount::query()->firstOrCreate(
            ['customer_id' => $customer->id],
            ['business_id' => TenantContext::businessId(), 'balance' => 0],
        );
    }

    /**
     * Increase what the customer owes (a credit sale / charge).
     */
    public function charge(
        Customer $customer,
        float $amount,
        string $description,
        ?string $reference = null,
        string $type = 'charge',
        ?int $saleId = null,
        ?int $sessionId = null,
        ?int $invoiceId = null,
        ?int $posPaymentId = null,
    ): CustomerTransaction {
        $amount = round($amount, 2);

        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'The charge amount must be greater than zero.', 422);
        }

        return DB::transaction(function () use ($customer, $amount, $description, $reference, $type, $saleId, $sessionId, $invoiceId, $posPaymentId) {
            $account = $this->lockAccount($customer);
            $account->balance = round((float) $account->balance + $amount, 2);
            $account->save();

            return CustomerTransaction::create([
                'customer_id' => $customer->id,
                'business_id' => TenantContext::businessId(),
                'customer_session_id' => $sessionId,
                'invoice_id' => $invoiceId,
                'pos_payment_id' => $posPaymentId,
                'sale_id' => $saleId,
                'type' => $type,
                'description' => $description,
                'debit' => $amount,
                'credit' => 0,
                'balance_after' => $account->balance,
                'reference' => $reference,
                'created_by' => auth()->id(),
            ]);
        });
    }

    /**
     * Record a customer payment. The business may require finance confirmation;
     * in that mode the payment stays pending and no ledger entry is posted yet.
     *
     * @return array{0: CustomerPayment, 1: CustomerTransaction|null}
     */
    public function recordPayment(
        Customer $customer,
        float $amount,
        string $method,
        ?string $reference = null,
        ?string $notes = null,
        ?int $invoiceId = null,
        ?int $sessionId = null,
    ): array {
        $amount = round($amount, 2);

        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'The payment amount must be greater than zero.', 422);
        }

        $needsConfirmation = BusinessSetting::value('customer_payment_confirmation_mode', null) === 'finance';

        return DB::transaction(function () use ($customer, $amount, $method, $reference, $notes, $invoiceId, $sessionId, $needsConfirmation) {
            $payment = CustomerPayment::create([
                'customer_id' => $customer->id,
                'business_id' => TenantContext::businessId(),
                'customer_invoice_id' => $invoiceId,
                'amount' => $amount,
                'method' => $method,
                'reference' => $reference ?? ReferenceGenerator::make('CPAY'),
                'notes' => $notes,
                'status' => $needsConfirmation ? 'pending' : 'confirmed',
                'recorded_by' => auth()->id(),
                'confirmed_at' => $needsConfirmation ? null : now(),
                'confirmed_by' => $needsConfirmation ? null : auth()->id(),
            ]);

            if ($needsConfirmation) {
                User::query()->where('is_active', true)->get()
                    ->filter(fn (User $user) => $user->can('finance.payment_approve'))
                    ->each(fn (User $user) => Notification::notify(
                        (int) $user->id,
                        'customer.payment_pending',
                        'Customer payment awaiting confirmation',
                        sprintf('A payment of %s for %s needs finance confirmation.', $amount, $customer->name),
                        ['customer_payment_id' => $payment->id, 'reference' => $payment->reference],
                    ));

                return [$payment, null];
            }

            $transaction = $this->postPayment($payment, $sessionId);

            return [$payment, $transaction];
        });
    }

    /** Confirm a pending payment: post the ledger entry and generate its receipt. */
    public function confirmPayment(CustomerPayment $payment, User $user, ?int $sessionId = null): array
    {
        if ($payment->status !== 'pending') {
            throw new ApiException('PAYMENT_NOT_PENDING', 'Only a pending payment can be confirmed.', 422);
        }

        return DB::transaction(function () use ($payment, $user, $sessionId) {
            $payment = CustomerPayment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();
            if ($payment->status !== 'pending') {
                throw new ApiException('PAYMENT_NOT_PENDING', 'This payment was already decided.', 422);
            }

            $payment->forceFill([
                'status' => 'confirmed',
                'confirmed_at' => now(),
                'confirmed_by' => $user->id,
            ])->save();

            $transaction = $this->postPayment($payment, $sessionId);
            $receipt = $this->receipts->forPayment($payment, $user);

            return [$payment, $transaction, $receipt];
        });
    }

    /** Apply a deposit deduction against the customer's receivable / sale. */
    public function applyDepositDeduction(
        Customer $customer,
        float $amount,
        ?int $saleId,
        ?int $sessionId,
        string $reference,
        string $description,
    ): CustomerTransaction {
        $amount = round($amount, 2);
        $account = $this->lockAccount($customer);
        $account->balance = round((float) $account->balance - $amount, 2);
        $account->save();

        $transaction = CustomerTransaction::create([
            'customer_id' => $customer->id,
            'business_id' => TenantContext::businessId() ?? (int) $customer->business_id,
            'customer_session_id' => $sessionId,
            'sale_id' => $saleId,
            'type' => 'deposit_deduction',
            'description' => $description,
            'debit' => 0,
            'credit' => $amount,
            'balance_after' => $account->balance,
            'reference' => $reference,
            'created_by' => auth()->id(),
        ]);

        if ($saleId !== null) {
            $sale = Sale::query()->whereKey($saleId)->first();
            if ($sale !== null && (int) $sale->customer_id === (int) $customer->id) {
                $paid = round((float) $sale->paid_amount + $amount, 2);
                $sale->forceFill([
                    'paid_amount' => min($paid, (float) $sale->total),
                    'payment_status' => $paid + 0.001 >= (float) $sale->total ? 'paid' : 'partially_paid',
                ])->save();
            }
        }

        return $transaction;
    }

    private function postPayment(CustomerPayment $payment, ?int $sessionId = null): CustomerTransaction
    {
        $customer = Customer::query()->findOrFail($payment->customer_id);
        $account = $this->lockAccount($customer);
        $amount = (float) $payment->amount;
        $account->balance = round((float) $account->balance - $amount, 2);
        $account->save();

        $transaction = CustomerTransaction::create([
            'customer_id' => $customer->id,
            'business_id' => TenantContext::businessId() ?? (int) $payment->business_id,
            'customer_session_id' => $sessionId,
            'invoice_id' => $payment->customer_invoice_id,
            'payment_id' => $payment->id,
            'type' => 'payment',
            'description' => 'Payment received'.($payment->notes ? ': '.$payment->notes : ''),
            'debit' => 0,
            'credit' => $amount,
            'balance_after' => $account->balance,
            'reference' => $payment->reference,
            'created_by' => auth()->id(),
        ]);

        if ($sessionId !== null) {
            $session = CustomerSession::query()->find($sessionId);
            if ($session !== null && (int) $session->customer_id === (int) $payment->customer_id) {
                CustomerSessionItem::query()->firstOrCreate(
                    [
                        'customer_session_id' => $session->id,
                        'source_type' => 'payment',
                        'source_id' => $payment->id,
                    ],
                    [
                        'business_id' => $session->business_id,
                        'branch_id' => $session->branch_id,
                        'transaction_type' => 'payment',
                        'amount' => -$amount,
                        'currency' => $payment->customer?->account?->currency ?? null,
                        'attached_by' => auth()->id(),
                        'attached_at' => now(),
                    ],
                );
            }
        }

        if ($payment->customer_invoice_id !== null) {
            app(CustomerInvoiceService::class)->applyPayment(
                CustomerInvoice::query()->findOrFail($payment->customer_invoice_id),
                $amount,
            );
        }

        $this->receipts->forPayment($payment, auth()->user());

        return $transaction;
    }

    /**
     * Reduce what the customer owes without recording a cash payment
     * (used when a credit sale is cancelled or refunded).
     */
    public function refund(
        Customer $customer,
        float $amount,
        string $description,
        ?string $reference = null,
        string $type = 'refund',
        ?int $invoiceId = null,
        ?int $sessionId = null,
        ?int $reversalOf = null,
    ): CustomerTransaction {
        $amount = round($amount, 2);

        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'The refund amount must be greater than zero.', 422);
        }

        return DB::transaction(function () use ($customer, $amount, $description, $reference, $type, $invoiceId, $sessionId, $reversalOf) {
            $account = $this->lockAccount($customer);
            $account->balance = round((float) $account->balance - $amount, 2);
            $account->save();

            return CustomerTransaction::create([
                'customer_id' => $customer->id,
                'business_id' => TenantContext::businessId(),
                'customer_session_id' => $sessionId,
                'invoice_id' => $invoiceId,
                'reversal_of' => $reversalOf,
                'type' => $type,
                'description' => $description,
                'debit' => 0,
                'credit' => $amount,
                'balance_after' => $account->balance,
                'reference' => $reference,
                'created_by' => auth()->id(),
            ]);
        });
    }

    public function ledger(Customer $customer, array $filters = [], int $perPage = 15): LengthAwarePaginator
    {
        return CustomerTransaction::query()
            ->with(['session', 'invoice', 'payment', 'sale'])
            ->where('customer_id', $customer->id)
            ->when(! empty($filters['type']), fn ($q) => $q->where('type', $filters['type']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('created_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('created_at', '<=', $filters['to']))
            ->when(! empty($filters['customer_session_id']), fn ($q) => $q->where('customer_session_id', (int) $filters['customer_session_id']))
            ->when(! empty($filters['invoice_id']), fn ($q) => $q->where('invoice_id', (int) $filters['invoice_id']))
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function statement(Customer $customer, ?string $from = null, ?string $to = null): array
    {
        $base = CustomerTransaction::query()->where('customer_id', $customer->id);

        $opening = $from === null
            ? 0.0
            : (float) (clone $base)
                ->where('created_at', '<', Carbon::parse($from)->startOfDay())
                ->selectRaw('COALESCE(SUM(debit - credit), 0) AS opening')
                ->value('opening');

        $entries = (clone $base)
            ->when($from, fn ($q) => $q->where('created_at', '>=', Carbon::parse($from)->startOfDay()))
            ->when($to, fn ($q) => $q->where('created_at', '<=', Carbon::parse($to)->endOfDay()))
            ->orderBy('created_at')
            ->orderBy('id')
            ->get();

        $charges = (float) $entries->sum('debit');
        $payments = (float) $entries->sum('credit');

        return [
            'customer_id' => $customer->id,
            'opening_balance' => round($opening, 2),
            'charges' => round($charges, 2),
            'payments' => round($payments, 2),
            'closing_balance' => round($opening + $charges - $payments, 2),
            'entries' => $entries->map(fn (CustomerTransaction $entry) => [
                'id' => $entry->id,
                'date' => $entry->created_at?->toIso8601String(),
                'description' => $entry->description ?? ucfirst($entry->type),
                'debit' => (float) $entry->debit,
                'credit' => (float) $entry->credit,
                'balance' => (float) $entry->balance_after,
            ])->values()->all(),
        ];
    }

    private function lockAccount(Customer $customer): CustomerAccount
    {
        $account = CustomerAccount::query()
            ->where('customer_id', $customer->id)
            ->lockForUpdate()
            ->first();

        if ($account === null) {
            $account = CustomerAccount::create([
                'customer_id' => $customer->id,
                'business_id' => TenantContext::businessId(),
                'balance' => 0,
            ]);
        }

        return $account;
    }
}