<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Payment;
use App\Models\PaymentAllocation;
use App\Models\Sale;
use App\Models\SaleReceipt;
use App\Models\User;
use App\Support\ReferenceGenerator;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

/** Payment-first POS settlement: one payment record per tender, posted once on confirmation. */
class SalePaymentService
{
    public function __construct(
        private readonly AccountingService $accounting,
        private readonly JournalService $journal,
        private readonly CustomerLedgerService $ledger,
        private readonly CustomerDepositService $deposits,
        private readonly SaleReceiptService $receipts,
    ) {
    }

    /** @return Collection<int, Payment> */
    public function createPending(Sale $sale, string $method, array $input, User $user, ?string $clientRequestId = null): Collection
    {
        $tenders = $this->resolveTenders($sale, $method, $input);
        $created = new Collection();

        DB::transaction(function () use ($sale, $tenders, $user, $clientRequestId, &$created) {
            $groupId = null;
            foreach ($tenders as $tender) {
                $payment = Payment::create([
                    'business_id' => $sale->business_id,
                    'branch_id' => $sale->branch_id,
                    'sale_id' => $sale->id,
                    'customer_id' => $sale->customer_id,
                    'reference' => ReferenceGenerator::make('PAY'),
                    'method' => $tender['method'],
                    'source' => $tender['source'],
                    'payment_group_id' => $groupId,
                    'customer_deposit_id' => $tender['customer_deposit_id'] ?? null,
                    'amount' => $tender['amount'],
                    'currency' => $sale->currency ?? 'NGN',
                    'status' => 'pending',
                    'bank_reference' => $tender['bank_reference'] ?? null,
                    'notes' => $input['notes'] ?? null,
                    'cash_received' => $tender['cash_received'] ?? null,
                    'change_due' => $tender['change_due'] ?? 0,
                    // Unique per (business_id, client_request_id): keep it only on
                    // the first tender of a split checkout.
                    'client_request_id' => $groupId === null ? $clientRequestId : null,
                    'created_by' => $user->id,
                ]);

                $groupId ??= (int) $payment->id;
                if (count($tenders) > 1) {
                    $payment->forceFill(['payment_group_id' => $groupId])->save();
                }
                $created->push($payment);
            }
        });

        return $created;
    }

    /** Confirm every pending payment for a sale, or synthesize one for legacy sales. */
    public function confirmForSale(Sale $sale, ?User $user = null, ?string $method = null): Collection
    {
        $actor = $user ?? $this->journal->actor(null);
        $sale->loadMissing(['payments', 'customer', 'branch.business', 'user']);

        $fallbackMethod = $method ?? ($sale->approval_state['method'] ?? ($sale->payment_status === 'credit' ? 'credit' : 'cash'));

        // Credit sales must not create payment records/entries.
        if ((string) $fallbackMethod === 'credit' || ($sale->payment_status === 'credit' && ($sale->approval_state['method'] ?? null) === 'credit')) {
            DB::transaction(function () use ($sale, $actor) {
                if ($sale->customer === null) {
                    throw new ApiException('customer_required', 'A credit sale requires a customer.', 422);
                }

                $alreadyCharged = \App\Models\CustomerTransaction::query()
                    ->where('sale_id', $sale->id)
                    ->where('type', 'charge')
                    ->exists();

                if (! $alreadyCharged) {
                    $this->ledger->charge(
                        $sale->customer,
                        (float) $sale->total,
                        'Credit sale '.$sale->reference,
                        $sale->reference,
                        'charge',
                        (int) $sale->id,
                        $sale->customer_session_id === null ? null : (int) $sale->customer_session_id,
                        null,
                        null,
                    );
                }

                $this->accounting->postOnce(
                    'credit',
                    'income',
                    'Sales',
                    $sale->reference,
                    (float) $sale->total,
                    'sale',
                    (int) $sale->id,
                    $sale->branch_id === null ? null : (int) $sale->branch_id,
                    (int) $actor->id,
                    $sale->created_at,
                );

                $this->refreshSalePaymentState($sale);
            });

            return $sale->payments()->whereRaw('1 = 0')->get();
        }

        $pending = $sale->payments->where('status', 'pending')->values();
        if ($pending->isEmpty() && ! $sale->payments->contains(fn (Payment $p) => in_array($p->status, ['confirmed', 'superseded'], true))) {
            $pending = $this->createPending($sale, (string) $fallbackMethod, [
                'customer_deposit_id' => $sale->approval_state['customer_deposit_id'] ?? null,
            ], $actor)->all();
            $pending = collect($pending);
        }

        DB::transaction(function () use ($sale, $pending, $actor) {
            foreach ($pending as $payment) {
                $this->confirm($payment, $actor, $sale);
            }

            // One simplified income line for the accounting dashboard; double-entry lives per payment.
            $this->accounting->postOnce(
                'credit',
                'income',
                'Sales',
                $sale->reference,
                (float) $sale->total,
                'sale',
                (int) $sale->id,
                $sale->branch_id === null ? null : (int) $sale->branch_id,
                (int) $actor->id,
                $sale->created_at,
            );

            $this->refreshSalePaymentState($sale);
        });

        return SaleReceipt::query()->whereIn('payment_id', $pending->pluck('id'))->exists()
            ? $pending->map(fn (Payment $p) => $p->fresh('receipt'))->values()
            : $pending->map(fn (Payment $p) => $p->fresh())->values();
    }

    /** Confirm one payment: allocate to sale, post ledger/journal once, issue its receipt. */
    public function confirm(Payment $payment, ?User $user = null, ?Sale $sale = null): Payment
    {
        $actor = $user ?? $this->journal->actor(null);

        return DB::transaction(function () use ($payment, $actor, $sale) {
            $locked = Payment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();
            if ($locked->status === 'confirmed') {
                return $locked->load('receipt');
            }
            if ($locked->status !== 'pending') {
                throw new ApiException('PAYMENT_NOT_CONFIRMABLE', 'Only a pending payment can be confirmed.', 422);
            }

            $sale ??= $locked->sale()->with(['items', 'customer', 'branch.business', 'user'])->firstOrFail();

            if ($locked->source === 'deposit_deduction') {
                $deposit = \App\Models\CustomerDeposit::query()->find($locked->customer_deposit_id);
                if ($deposit === null || (int) $deposit->customer_id !== (int) $sale->customer_id) {
                    throw new ApiException('INVALID_DEPOSIT', 'Select a deposit belonging to this customer.', 422);
                }
                $this->deposits->applyToSale($actor, $deposit, $sale, $locked);
            } elseif ($locked->source === 'credit_settlement') {
                // Credit sales must not have a payment record/entry. Legacy pending
                // credit settlement payments are voided; confirmForSale posts the
                // customer ledger charge directly.
                $locked->forceFill(['status' => 'voided', 'confirmed_at' => now()])->save();
                $this->refreshSalePaymentState($sale);

                return $locked;
            }

            $locked->forceFill([
                'status' => 'confirmed',
                'confirmed_by' => (int) $actor->id,
                'confirmed_at' => now(),
            ])->save();

            PaymentAllocation::query()->firstOrCreate(
                ['payment_id' => $locked->id, 'sale_id' => $sale->id],
                ['amount' => (float) $locked->amount],
            );

            if ($locked->source !== 'deposit_deduction') {
                $this->postPaymentJournal($locked, $sale, $actor);
            }

            $this->receipts->forPayment($locked, $actor, $sale);

            return $locked->load('receipt');
        });
    }

    public function voidForSale(Sale $sale, ?User $user = null): void
    {
        Payment::query()->where('sale_id', $sale->id)->where('status', 'pending')->update([
            'status' => 'voided',
            'confirmed_by' => $user?->id,
            'confirmed_at' => now(),
        ]);
    }

    /** @return array<int, array<string, mixed>> */
    private function resolveTenders(Sale $sale, string $method, array $input): array
    {
        $total = round((float) $sale->total, 2);

        if ($method === 'split') {
            $split = $input['split'] ?? [];
            $sum = round(array_sum(array_map(fn ($part) => (float) ($part['amount'] ?? 0), $split)), 2);
            if ($sum + 0.001 < $total) {
                throw new ApiException('insufficient_payment', 'Split payments do not cover the sale total.', 422);
            }

            $tenders = [];
            foreach (array_values($split) as $part) {
                $partMethod = (string) ($part['method'] ?? 'cash');
                $partAmount = round((float) ($part['amount'] ?? 0), 2);
                if ($partAmount <= 0) {
                    continue;
                }
                if (! in_array($partMethod, ['cash', 'bank_transfer', 'card', 'online'], true)) {
                    throw new ApiException('INVALID_SPLIT_METHOD', 'Unsupported split payment method.', 422);
                }
                $tender = [
                    'method' => $partMethod,
                    'amount' => $partAmount,
                    'source' => 'pos_sale',
                ];
                if ($partMethod === 'cash') {
                    $tender['cash_received'] = $partAmount;
                    $tender['change_due'] = 0;
                }
                if (isset($part['bank_reference'])) {
                    $tender['bank_reference'] = (string) $part['bank_reference'];
                }
                $tenders[] = $tender;
            }

            return $tenders;
        }

        if ($method === 'cash') {
            $cashReceived = isset($input['cash_received']) ? (float) $input['cash_received'] : $total;
            if ($cashReceived + 0.001 < $total) {
                throw new ApiException('insufficient_payment', 'Cash received is less than the amount due.', 422);
            }

            return [[
                'method' => 'cash',
                'amount' => $total,
                'source' => 'pos_sale',
                'cash_received' => $cashReceived,
                'change_due' => round($cashReceived - $total, 2),
            ]];
        }

        if ($method === 'deposit') {
            return [[
                'method' => 'deposit',
                'amount' => $total,
                'source' => 'deposit_deduction',
                'customer_deposit_id' => isset($input['customer_deposit_id']) ? (int) $input['customer_deposit_id'] : null,
            ]];
        }

        if ($method === 'credit') {
            // Credit sales do not create a payment record/entry.
            return [];
        }

        return [[
            'method' => $method,
            'amount' => $total,
            'source' => 'pos_sale',
            'bank_reference' => $input['bank_reference'] ?? null,
        ]];
    }

    private function postPaymentJournal(Payment $payment, Sale $sale, User $actor): void
    {
        $debitCode = $payment->source === 'credit_settlement'
            ? '1300'
            : ($payment->method === 'cash' ? '1100' : '1200');
        $debit = $this->journal->accountByCode($debitCode);
        $sales = $this->journal->accountByCode('4100');

        if ($debit === null || $sales === null) {
            return;
        }

        $this->journal->postForSource(
            $actor,
            'payment',
            (int) $payment->id,
            'Payment '.$payment->reference.' · '.$sale->reference,
            $sale->created_at?->toDateString() ?? now()->toDateString(),
            $this->journal->accountLines($debit, $sales, (float) $payment->amount, 'Sale '.$sale->reference),
            $sale->branch_id === null ? null : (int) $sale->branch_id,
        );
    }

    private function refreshSalePaymentState(Sale $sale): void
    {
        $confirmed = PaymentAllocation::query()
            ->where('sale_id', $sale->id)
            ->whereHas('payment', fn ($q) => $q->where('status', 'confirmed'))
            ->sum('amount');

        $hasCredit = Payment::query()->where('sale_id', $sale->id)
            ->where('source', 'credit_settlement')
            ->where('status', 'confirmed')
            ->exists();

        $isCreditSale = $hasCredit
            || (($sale->approval_state['method'] ?? null) === 'credit')
            || ($sale->payment_status === 'credit' && ! $sale->payments()->where('source', '!=', 'credit_settlement')->exists());

        $paid = round((float) $confirmed, 2);
        $status = $isCreditSale ? 'credit' : ($paid + 0.001 >= (float) $sale->total ? 'paid' : 'partially_paid');

        $sale->forceFill([
            'paid_amount' => $isCreditSale ? 0 : $paid,
            'payment_status' => $status,
        ])->save();
    }
}
