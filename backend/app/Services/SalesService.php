<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\CustomerDeposit;
use App\Models\CustomerDepositLedgerEntry;
use App\Models\CustomerSession;
use App\Models\CustomerSessionItem;
use App\Models\Refund;
use App\Models\RefundItem;
use App\Models\Sale;
use App\Models\SaleApproval;
use App\Models\SaleItem;
use App\Models\SaleStatusHistory;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;

class SalesService
{
    public function __construct(
        private readonly InventoryService $inventory,
        private readonly CustomerLedgerService $ledger,
    ) {
    }

    public function index(array $filters, int $perPage): LengthAwarePaginator
    {
        $paginator = $this->filteredQuery($filters)->orderByDesc('id')->paginate($perPage);

        $paginator->setCollection(
            collect($paginator->items())->map(fn (Sale $sale) => $this->present($sale)),
        );

        return $paginator;
    }

    public function summary(array $filters): array
    {
        $query = $this->filteredQuery($filters);

        $count = (clone $query)->count();
        $gross = (float) (clone $query)->sum('total');

        $voidCount = (clone $query)
            ->whereIn('status', ['refunded', 'partially_refunded', 'cancelled'])
            ->count();

        $cancelledAmount = (float) (clone $query)->where('status', 'cancelled')->sum('total');
        $refundedAmount = (float) Refund::query()
            ->where('status', 'completed')
            ->whereIn('sale_id', (clone $query)->select('sales.id')->getQuery())
            ->sum('total');
        $voidAmount = $cancelledAmount + $refundedAmount;

        $tenders = (clone $query)
            ->setEagerLoads([])
            ->join('payments', 'sales.id', '=', 'payments.sale_id')
            ->selectRaw('payments.method as method, SUM(payments.amount) as amount')
            ->groupBy('payments.method')
            ->get()
            ->map(fn ($row) => [
                'method' => $row->method,
                'amount' => round((float) $row->amount, 2),
            ])
            ->values()
            ->all();

        return [
            'gross_total' => round($gross, 2),
            'count' => $count,
            'avg_total' => $count > 0 ? round($gross / $count, 2) : 0,
            'void_count' => $voidCount,
            'void_amount' => round($voidAmount, 2),
            'tenders' => $tenders,
        ];
    }

    private function filteredQuery(array $filters): \Illuminate\Database\Eloquent\Builder
    {
        $query = Sale::query()
            ->with(['customer', 'branch', 'user', 'payments']);

        TenantContext::scopeToBranch($query, 'sales.branch_id');

        return $query
            ->when($filters['status'] ?? null, fn ($q, $v) => $q->where('sales.status', $v))
            ->when($filters['payment_status'] ?? null, fn ($q, $v) => $q->where('sales.payment_status', $v))
            ->when($filters['customer_id'] ?? null, fn ($q, $v) => $q->where('sales.customer_id', (int) $v))
            ->when($filters['branch_id'] ?? \App\Support\TenantContext::branchId(), fn ($q, $v) => $q->where('sales.branch_id', (int) $v))
            ->when($filters['user_id'] ?? null, fn ($q, $v) => $q->where('sales.user_id', (int) $v))
            ->when($filters['payment_method'] ?? null, fn ($q, $v) => $q->whereHas('payments', fn ($p) => $p->where('method', $v)))
            ->when($filters['product_id'] ?? null, fn ($q, $v) => $q->whereHas('items', fn ($i) => $i->where('product_id', (int) $v)))
            ->when($filters['department_id'] ?? null, function ($q, $v) {
                $q->whereHas('items', function ($i) use ($v) {
                    $i->whereHas('product', fn ($p) => $p->where('department_id', (int) $v));
                });
            })
            ->when($filters['from'] ?? null, fn ($q, $v) => $q->whereDate('sales.created_at', '>=', $v))
            ->when($filters['to'] ?? null, fn ($q, $v) => $q->whereDate('sales.created_at', '<=', $v))
            ->when($filters['search'] ?? null, function ($q, $v) {
                $like = '%'.$v.'%';
                $q->where('sales.reference', 'like', $like);
            });
    }

    public function present(Sale $sale, bool $detailed = false): array
    {
        $sale->loadMissing(['customer', 'branch', 'user']);

        $data = [
            'id' => $sale->id,
            'reference' => $sale->reference,
            'customer_id' => $sale->customer_id,
            'customer_name' => $sale->customer?->name,
            'branch_id' => $sale->branch_id,
            'branch_name' => $sale->branch?->name,
            'user_id' => $sale->user_id,
            'sales_rep' => $sale->user?->name ?? 'Staff',
            'status' => $sale->status,
            'verification_status' => $sale->verification_status ?? 'pending',
            'receipt_path' => $sale->receipt_path,
            'payment_status' => $sale->payment_status,
            'subtotal' => (float) $sale->subtotal,
            'discount_total' => (float) $sale->discount_total,
            'tax_total' => (float) $sale->tax_total,
            'total' => (float) $sale->total,
            'paid_amount' => (float) $sale->paid_amount,
            'change_due' => (float) $sale->change_due,
            'currency' => $sale->currency,
            'item_count' => $sale->relationLoaded('items') ? $sale->items->count() : $sale->items()->count(),
            'refunded_total' => $this->refundedTotal($sale),
            'payment_methods' => $sale->relationLoaded('payments')
                ? $sale->payments->pluck('method')->unique()->values()->all()
                : [],
            'created_at' => $sale->created_at?->toIso8601String(),
        ];

        if ($detailed) {
            $sale->loadMissing(['items', 'payments.receipt', 'refunds.items', 'history.user', 'approvals']);

            $data['items'] = $sale->items->map(fn (SaleItem $item) => [
                'id' => $item->id,
                'product_id' => $item->product_id,
                'variant_id' => $item->variant_id,
                'name' => $item->name,
                'variant_name' => $item->variant_name,
                'sku' => $item->sku,
                'quantity' => (float) $item->quantity,
                'refunded_quantity' => $this->refundedByItem($sale)[$item->id] ?? 0.0,
                'unit_price' => (float) $item->unit_price,
                'cost_price' => (float) $item->cost_price,
                'discount' => (float) $item->discount,
                'tax' => (float) $item->tax,
                'line_total' => (float) $item->line_total,
            ])->values()->all();

            $data['payments'] = $sale->payments->map(fn ($payment) => [
                'id' => $payment->id,
                'reference' => $payment->reference,
                'method' => $payment->method,
                'source' => $payment->source ?? 'pos_sale',
                'amount' => (float) $payment->amount,
                'status' => $payment->status,
                'receipt_id' => $payment->receipt?->id,
                'receipt_reference' => $payment->receipt?->reference,
                'created_at' => $payment->created_at?->toIso8601String(),
            ])->values()->all();

            $data['payment_methods'] = $sale->payments->pluck('method')->unique()->values()->all();

            $data['refunds'] = $sale->refunds->map(fn (Refund $refund) => [
                'id' => $refund->id,
                'reference' => $refund->reference,
                'total' => (float) $refund->total,
                'reason' => $refund->reason,
                'status' => $refund->status,
                'created_at' => $refund->created_at?->toIso8601String(),
                'items' => $refund->items->map(fn (RefundItem $item) => [
                    'sale_item_id' => $item->sale_item_id,
                    'product_id' => $item->product_id,
                    'quantity' => (float) $item->quantity,
                    'amount' => (float) $item->amount,
                ])->values()->all(),
            ])->values()->all();

            $data['history'] = $sale->history->map(fn (SaleStatusHistory $entry) => [
                'from_status' => $entry->from_status,
                'to_status' => $entry->to_status,
                'user' => $entry->user?->name,
                'reason' => $entry->reason,
                'created_at' => $entry->created_at?->toIso8601String(),
            ])->values()->all();
        }

        return $data;
    }

    public function cancel(Sale $sale, ?string $reason, int $userId): Sale
    {
        if (in_array($sale->status, ['cancelled', 'refunded'], true)) {
            throw new ApiException('invalid_state', 'This sale can no longer be cancelled.', 422);
        }

        return DB::transaction(function () use ($sale, $reason, $userId) {
            $from = $sale->status;
            $sale->loadMissing(['items', 'customer.account']);

            if ($from === 'completed') {
                foreach ($sale->items as $item) {
                    if ($item->product_id === null) {
                        continue;
                    }

                    $this->inventory->move(
                        (int) $sale->branch_id,
                        (int) $item->product_id,
                        $item->variant_id,
                        (float) $item->quantity,
                        'return',
                        'Sale cancelled',
                        $sale->reference.'-CANCEL',
                        null,
                        $userId,
                    );
                }

                if ($sale->payment_status === 'credit' && $sale->customer !== null) {
                    $this->ledger->refund(
                        $sale->customer,
                        (float) $sale->total,
                        'Credit sale cancelled '.$sale->reference,
                        (string) $sale->reference,
                        'reversal',
                    );
                }

                if (in_array($sale->payment_status, ['paid', 'credit'], true)) {
                    Refund::create([
                        'business_id' => $sale->business_id,
                        'branch_id' => $sale->branch_id,
                        'sale_id' => $sale->id,
                        'reference' => ReferenceGenerator::make('REF'),
                        'reason' => $reason ?? 'Sale cancelled',
                        'total' => (float) $sale->total,
                        'status' => 'completed',
                        'created_by' => $userId,
                        'approved_by' => $userId,
                    ]);
                }

                $paymentStatus = match ($sale->payment_status) {
                    'paid' => 'refunded',
                    'credit' => 'cancelled',
                    default => $sale->payment_status,
                };

                $sale->forceFill(['status' => 'cancelled', 'payment_status' => $paymentStatus])->save();
                app(SalePaymentService::class)->voidForSale($sale);
            } elseif (in_array($from, ['awaiting_approval', 'awaiting_verification'], true)) {
                SaleApproval::query()
                    ->where('sale_id', $sale->id)
                    ->where('status', 'pending')
                    ->update([
                        'status' => 'rejected',
                        'approver_id' => $userId,
                        'reason' => $reason ?? 'Sale cancelled',
                        'decided_at' => now(),
                    ]);
                \App\Models\FinanceApproval::query()
                    ->where('subject_type', 'sale')
                    ->where('subject_id', $sale->id)
                    ->where('status', 'pending')
                    ->update([
                        'status' => 'rejected',
                        'approver_id' => $userId,
                        'notes' => $reason ?? 'Sale cancelled',
                        'decided_at' => now(),
                    ]);
                app(SalePaymentService::class)->voidForSale($sale);

                $sale->forceFill([
                    'status' => 'cancelled',
                    'payment_status' => 'cancelled',
                    'verification_status' => 'rejected',
                    'approval_state' => array_merge((array) $sale->approval_state, ['status' => 'cancelled']),
                ])->save();
            } else {
                $sale->forceFill(['status' => 'cancelled'])->save();
            }

            $this->recordStatus($sale, $from, 'cancelled', $userId, $reason);

            \App\Models\CustomerSessionItem::query()
                ->where('source_type', 'sale')
                ->where('source_id', $sale->id)
                ->delete();
            $sale->forceFill(['customer_session_id' => null])->save();

            return $sale->fresh(['items', 'customer', 'branch', 'user', 'payments', 'refunds', 'history']);
        });
    }

    /**
     * @param  array<int, array{sale_item_id: int, quantity: float|int}>  $lines
     * @return array{refund: Refund, sale: Sale}
     */
    public function refund(Sale $sale, array $lines, ?string $reason, int $userId, string $type = 'refund_to_customer'): array
    {
        if (! in_array($sale->status, ['completed', 'verified', 'partially_refunded'], true)) {
            throw new ApiException('invalid_state', 'Only completed sales can be refunded.', 422);
        }

        if (! in_array($type, ['refund_to_customer', 'charge_customer'], true)) {
            throw new ApiException('validation_error', 'Unsupported Debit Customer type.', 422);
        }

        $sale->loadMissing(['items', 'customer.account']);
        $items = $sale->items->keyBy('id');
        $already = $this->refundedByItem($sale);

        $prepared = [];
        $total = 0.0;

        foreach ($lines as $line) {
            $itemId = (int) ($line['sale_item_id'] ?? 0);
            $quantity = (float) ($line['quantity'] ?? 0);

            if ($quantity <= 0) {
                continue;
            }

            $item = $items->get($itemId);

            if ($item === null) {
                throw new ApiException('validation_error', 'One of the refund lines does not belong to this sale.', 422);
            }

            $refundable = (float) $item->quantity - (float) ($already[$itemId] ?? 0);

            if ($quantity > $refundable + 0.0001) {
                throw new ApiException('validation_error', 'Refund quantity exceeds the refundable amount.', 422);
            }

            $amount = round((float) $item->unit_price * $quantity, 2);
            $prepared[] = ['item' => $item, 'quantity' => $quantity, 'amount' => $amount];
            $total += $amount;
        }

        if ($prepared === []) {
            throw new ApiException('validation_error', 'Provide at least one refund line.', 422);
        }

        $total = round($total, 2);

        return DB::transaction(function () use ($sale, $prepared, $total, $reason, $userId, $type) {
            $refund = Refund::create([
                'business_id' => $sale->business_id,
                'branch_id' => $sale->branch_id,
                'sale_id' => $sale->id,
                'reference' => ReferenceGenerator::make('REF'),
                'reason' => $reason ?? 'Customer refund',
                'type' => $type,
                'total' => $total,
                'status' => 'pending',
                'created_by' => $userId,
                'approved_by' => null,
            ]);

            foreach ($prepared as $entry) {
                /** @var SaleItem $item */
                $item = $entry['item'];

                RefundItem::create([
                    'refund_id' => $refund->id,
                    'sale_item_id' => $item->id,
                    'product_id' => $item->product_id,
                    'quantity' => $entry['quantity'],
                    'amount' => $entry['amount'],
                ]);
            }

            app(FinanceApprovalService::class)->request(
                User::query()->findOrFail($userId),
                'refund',
                (int) $refund->id,
                FinanceApprovalService::REFUND,
                [
                    'reference' => $refund->reference,
                    'type' => $type,
                    'total' => $total,
                    'sale_reference' => $sale->reference,
                ],
                [],
                $reason,
            );

            return [
                'refund' => $refund->fresh('items'),
                'sale' => $sale->fresh(['items', 'customer', 'branch', 'user', 'payments', 'refunds', 'history']),
            ];
        });
    }

    /** Executes a refund only after Finance has approved it. */
    public function executeRefund(Refund $refund, int $approverId, ?string $notes = null): Refund
    {
        if ($refund->status !== 'pending') {
            throw new ApiException('invalid_state', 'This refund has already been decided.', 422);
        }

        return DB::transaction(function () use ($refund, $approverId, $notes) {
            $refund->loadMissing(['items', 'customer.account', 'sale.items', 'sale.customer.account']);
            $sale = $refund->sale;
            $isCharge = ($refund->type ?? 'refund_to_customer') === 'charge_customer';

            $refund->forceFill([
                'status' => 'completed',
                'approved_by' => $approverId,
            ])->save();

            // Standalone Debit Customer (no linked sale): insert a Debit entry on the session ledger.
            if ($sale === null) {
                if ($refund->customer !== null) {
                    $sessionId = $refund->customer_session_id;
                    if ($sessionId === null) {
                        $sessionId = CustomerSession::query()
                            ->where('customer_id', $refund->customer_id)
                            ->where('status', 'open')
                            ->value('id');
                    }
                    $sessionId = $sessionId === null ? null : (int) $sessionId;

                    $this->ledger->charge(
                        $refund->customer,
                        (float) $refund->total,
                        'Debit Customer · '.($isCharge ? 'Charge Customer' : 'Refund to Customer').' '.$refund->reference,
                        (string) $refund->reference,
                        $isCharge ? 'debit_customer_charge' : 'debit_customer_refund',
                        null,
                        $sessionId,
                    );

                    // If customer has deposit (positive balance), apply it so only excess becomes receivable.
                    $this->applyDepositsToCharge(
                        $refund->customer,
                        (float) $refund->total,
                        (string) $refund->reference,
                        $sessionId,
                        $refund->created_by,
                        null,
                    );

                    if ($sessionId !== null) {
                        CustomerSessionItem::query()->firstOrCreate(
                            ['source_type' => 'debit_customer', 'source_id' => $refund->id],
                            [
                                'business_id' => (int) $refund->business_id,
                                'branch_id' => $refund->branch_id,
                                'customer_session_id' => $sessionId,
                                'transaction_type' => 'manual_charge',
                                'amount' => round((float) $refund->total, 2),
                                'currency' => null,
                                'attached_by' => $refund->created_by,
                                'attached_at' => now(),
                            ],
                        );
                    }
                }

                return $refund->fresh(['items']);
            }

            $items = $sale->items->keyBy('id');

            $sessionId = $sale->customer_session_id;
            if ($sessionId === null && $sale->customer_id !== null) {
                $sessionId = CustomerSession::query()
                    ->where('customer_id', $sale->customer_id)
                    ->where('status', 'open')
                    ->value('id');
            }
            $sessionId = $sessionId === null ? null : (int) $sessionId;

            if ($isCharge) {
                // Charge Customer: a standalone Debit entry on the customer's session ledger.
                if ($sale->customer !== null) {
                    $this->ledger->charge(
                        $sale->customer,
                        (float) $refund->total,
                        'Debit Customer · Charge Customer '.$refund->reference,
                        (string) $refund->reference,
                        'debit_customer_charge',
                        $sale->id,
                        $sessionId,
                    );

                    // Positive ledger/deposit balance is applied first; only excess becomes receivable.
                    $this->applyDepositsToCharge(
                        $sale->customer,
                        (float) $refund->total,
                        (string) $refund->reference,
                        $sessionId,
                        $approverId,
                        null,
                    );

                    if ($sessionId !== null) {
                        CustomerSessionItem::query()->firstOrCreate(
                            ['source_type' => 'debit_customer', 'source_id' => $refund->id],
                            [
                                'business_id' => (int) $refund->business_id,
                                'branch_id' => $refund->branch_id ?? $sale->branch_id,
                                'customer_session_id' => $sessionId,
                                'transaction_type' => 'manual_charge',
                                'amount' => round((float) $refund->total, 2),
                                'currency' => $sale->currency ?? null,
                                'attached_by' => $refund->created_by,
                                'attached_at' => now(),
                            ],
                        );
                    }
                }
            } else {
                foreach ($refund->items as $entry) {
                    $item = $items->get($entry->sale_item_id);

                    if ($item !== null && $item->product_id !== null && empty($item->is_service)) {
                        $this->inventory->move(
                            (int) $sale->branch_id,
                            (int) $item->product_id,
                            $item->variant_id,
                            (float) $entry->quantity,
                            'return',
                            'Customer refund',
                            (string) $refund->reference,
                            null,
                            $approverId,
                        );
                    }
                }

                // Refund to Customer: Debit entry on the customer's session ledger,
                // consuming any available deposit first so only excess becomes receivable.
                if ($sale->customer !== null) {
                    $this->ledger->charge(
                        $sale->customer,
                        (float) $refund->total,
                        'Debit Customer · Refund to Customer '.$refund->reference,
                        (string) $refund->reference,
                        'debit_customer_refund',
                        $sale->id,
                        $sessionId,
                    );
                    $this->applyDepositsToCharge(
                        $sale->customer,
                        (float) $refund->total,
                        (string) $refund->reference,
                        $sessionId,
                        $approverId,
                        null,
                    );
                    if ($sessionId !== null) {
                        CustomerSessionItem::query()->firstOrCreate(
                            ['source_type' => 'debit_customer', 'source_id' => $refund->id],
                            [
                                'business_id' => (int) $refund->business_id,
                                'branch_id' => $refund->branch_id ?? $sale->branch_id,
                                'customer_session_id' => $sessionId,
                                'transaction_type' => 'manual_charge',
                                'amount' => round((float) $refund->total, 2),
                                'currency' => $sale->currency ?? null,
                                'attached_by' => $refund->created_by,
                                'attached_at' => now(),
                            ],
                        );
                    }
                }

                $from = $sale->status;
                $fullyRefunded = $this->isFullyRefunded($sale->fresh('items'));

                $sale->forceFill([
                    'status' => $fullyRefunded ? 'refunded' : 'partially_refunded',
                    'payment_status' => $fullyRefunded ? 'refunded' : $sale->payment_status,
                ])->save();

                $this->recordStatus($sale, $from, $sale->status, $approverId, $notes ?? $refund->reason);
            }

            return $refund->fresh(['items']);
        });
    }

    private function isFullyRefunded(Sale $sale): bool
    {
        $refunded = $this->refundedByItem($sale);

        foreach ($sale->items as $item) {
            if (($refunded[$item->id] ?? 0.0) + 0.0001 < (float) $item->quantity) {
                return false;
            }
        }

        return $sale->items->isNotEmpty();
    }

    /**
     * @return array<int, float>
     */
    private function refundedByItem(Sale $sale): array
    {
        return RefundItem::query()
            ->whereHas('refund', fn ($q) => $q->whereNotIn('status', ['rejected', 'cancelled']))
            ->whereIn('sale_item_id', $sale->items->pluck('id'))
            ->selectRaw('sale_item_id, SUM(quantity) AS qty')
            ->groupBy('sale_item_id')
            ->pluck('qty', 'sale_item_id')
            ->map(fn ($value) => (float) $value)
            ->all();
    }

    private function refundedTotal(Sale $sale): float
    {
        return round((float) Refund::query()
            ->where('sale_id', $sale->id)
            ->where('status', 'completed')
            ->sum('total'), 2);
    }

    private function applyDepositsToCharge(\App\Models\Customer $customer, float $amount, string $reference, ?int $sessionId, ?int $userId, ?int $saleId = null): float
    {
        $remaining = round($amount, 2);
        $deposits = CustomerDeposit::query()
            ->where('customer_id', $customer->id)
            ->where('business_id', $customer->business_id)
            ->where('available_balance', '>', 0)
            ->orderBy('id')
            ->lockForUpdate()
            ->get();

        foreach ($deposits as $deposit) {
            if ($remaining <= 0.001) {
                break;
            }
            $take = round(min($remaining, (float) $deposit->available_balance), 2);
            $balanceAfter = round((float) $deposit->available_balance - $take, 2);
            $deposit->forceFill([
                'available_balance' => $balanceAfter,
                'total_deducted' => round((float) $deposit->total_deducted + $take, 2),
                'status' => $balanceAfter <= 0.001 ? 'depleted' : 'active',
            ])->save();

            CustomerDepositLedgerEntry::create([
                'business_id' => (int) $deposit->business_id,
                'customer_deposit_id' => $deposit->id,
                'customer_id' => $customer->id,
                'customer_session_id' => $sessionId,
                'type' => 'deduction',
                'amount' => -$take,
                'balance_after' => $balanceAfter,
                'reference' => $reference,
                'sale_id' => $saleId,
                'description' => 'Deposit applied to charge '.$reference,
                'created_by' => $userId,
                'happened_at' => now(),
            ]);

            $remaining = round($remaining - $take, 2);
        }

        $covered = round($amount - $remaining, 2);
        if ($covered > 0) {
            $this->ledger->applyDepositDeduction(
                $customer,
                $covered,
                $saleId,
                $sessionId,
                $reference,
                'Deposit applied to charge '.$reference,
            );
        }

        return $covered;
    }

    private function recordStatus(Sale $sale, string $from, string $to, int $userId, ?string $reason): void
    {
        SaleStatusHistory::create([
            'sale_id' => $sale->id,
            'from_status' => $from,
            'to_status' => $to,
            'user_id' => $userId,
            'reason' => $reason,
        ]);

        AuditLog::record('sale.'.$to, 'sale', $sale->id, [
            'from' => $from,
            'to' => $to,
            'reference' => $sale->reference,
        ], [], $reason);
    }
}
