<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\CustomerDeposit;
use App\Models\CustomerPayment;
use App\Models\CustomerSession;
use App\Models\CustomerSessionItem;
use App\Models\CustomerSessionReport;
use App\Models\CustomerTransaction;
use App\Models\Department;
use App\Models\Notification;
use App\Models\Sale;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class CustomerSessionService
{
    public static function isApprovedSale(?Sale $sale): bool
    {
        if (! $sale instanceof Sale) {
            return false;
        }
        if (in_array($sale->status, ['cancelled', 'awaiting_approval', 'awaiting_verification'], true)) {
            return false;
        }
        if (in_array($sale->verification_status, ['rejected', 'pending'], true) && (bool) $sale->requires_approval) {
            return false;
        }

        return true;
    }

    public function open(User $user, array $data): CustomerSession
    {
        $customer = Customer::query()->findOrFail((int) $data['customer_id']);
        $branchId = $data['branch_id'] ?? TenantContext::branchId();

        // A customer may have only ONE open session at a time, across all branches.
        $existing = DB::transaction(function () use ($customer) {
            Customer::query()->whereKey($customer->id)->lockForUpdate()->first();
            $query = CustomerSession::query();
        TenantContext::scopeToBranch($query);

        return $query
                ->where('customer_id', $customer->id)
                ->where('status', 'open')
                ->first();
        });
        if ($existing !== null) {
            throw new ApiException(
                'SESSION_ALREADY_OPEN',
                sprintf('This customer already has an open session (%s).', $existing->reference),
                422,
            );
        }

        $saleLimit = isset($data['sale_limit']) && $data['sale_limit'] !== null
            ? round((float) $data['sale_limit'], 2)
            : null;
        if ($saleLimit !== null && $saleLimit < 0) {
            throw new ApiException('validation_error', 'Sale limit cannot be negative.', 422);
        }

        $allowedDepartments = array_values(array_unique(array_map('intval', $data['allowed_department_ids'] ?? [])));
        if ($allowedDepartments !== []) {
            $found = Department::query()->whereIn('id', $allowedDepartments)->count();
            if ($found !== count($allowedDepartments)) {
                throw new ApiException('INVALID_DEPARTMENT', 'One or more selected departments do not exist.', 422);
            }
        }

        $session = CustomerSession::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => $branchId,
            'customer_id' => (int) $customer->id,
            'reference' => ReferenceGenerator::make('CSES'),
            'title' => $data['title'] ?? null,
            'sale_limit' => $saleLimit,
            'allowed_department_ids' => $allowedDepartments === [] ? null : $allowedDepartments,
            'status' => 'open',
            'opened_by' => $user->id,
            'opened_at' => now(),
            'notes' => $data['notes'] ?? null,
        ]);

        AuditLog::record('customer_session.opened', 'customer_session', $session->id, [
            'reference' => $session->reference,
            'customer' => $customer->name,
        ]);
        $this->notify(
            'customer_session.view',
            'customer.session_opened',
            'Customer session opened',
            sprintf('%s opened a session for %s.', $user->name, $customer->name),
            ['customer_session_id' => $session->id, 'reference' => $session->reference],
            $session->branch_id,
            $user->id,
        );

        return $session->load(['customer', 'branch', 'opener']);
    }

    public static function openFor(Customer $customer, ?int $branchId): ?CustomerSession
    {
        // One open session per customer globally, regardless of branch.
        return CustomerSession::query()
            ->where('customer_id', $customer->id)
            ->where('status', 'open')
            ->first();
    }

    /** Automatically link a POS sale to the customer's open session. */
    public static function linkSale(Sale $sale): void
    {
        if ($sale->customer_id === null) {
            return;
        }

        $customer = Customer::query()->find($sale->customer_id);
        if ($customer === null) {
            return;
        }

        $session = self::openFor($customer, $sale->branch_id === null ? null : (int) $sale->branch_id);
        if ($session === null) {
            return;
        }

        DB::transaction(function () use ($sale, $session) {
            $sale->forceFill(['customer_session_id' => $session->id])->save();
            CustomerSessionItem::query()->firstOrCreate(
                [
                    'customer_session_id' => $session->id,
                    'source_type' => 'sale',
                    'source_id' => $sale->id,
                ],
                [
                    'business_id' => $session->business_id,
                    'branch_id' => $session->branch_id,
                    'transaction_type' => 'sale',
                    'amount' => round((float) $sale->total, 2),
                    'currency' => $sale->currency,
                    'attached_by' => $sale->user_id,
                    'attached_at' => now(),
                ],
            );
            CustomerTransaction::query()
                ->where('sale_id', $sale->id)
                ->update(['customer_session_id' => $session->id]);
        });
    }

    public function list(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        return CustomerSession::query()
            ->with(['customer', 'branch', 'opener', 'closer', 'items.source'])
            ->when(! empty($filters['customer_id']), fn ($q) => $q->where('customer_id', (int) $filters['customer_id']))
            ->when(! empty($filters['branch_id']), fn ($q) => $q->where('branch_id', (int) $filters['branch_id']))
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['from']), fn ($q) => $q->where('opened_at', '>=', Carbon::parse($filters['from'])->startOfDay()))
            ->when(! empty($filters['to']), fn ($q) => $q->where('opened_at', '<=', Carbon::parse($filters['to'])->endOfDay()))
            ->orderByDesc('opened_at')
            ->paginate($perPage);
    }

    /** Sales and payments for the customer that are not yet grouped into a session. */
    public function eligibleItems(Customer $customer): array
    {
        $groupedSales = CustomerSessionItem::query()->where('source_type', 'sale');
        TenantContext::scopeToBranch($groupedSales);
        $groupedSales = $groupedSales->pluck('source_id')->all();
        $groupedPayments = CustomerSessionItem::query()->where('source_type', 'payment');
        TenantContext::scopeToBranch($groupedPayments);
        $groupedPayments = $groupedPayments->pluck('source_id')->all();

        $sales = Sale::query()
            ->where('customer_id', $customer->id)
            ->whereNotIn('id', $groupedSales)
            ->whereIn('status', ['completed', 'verified', 'partially_refunded', 'refunded'])
            ->where(function ($q) {
                $q->where('requires_approval', false)
                    ->orWhereIn('verification_status', ['verified', 'approved']);
            })
            ->orderByDesc('created_at')
            ->limit(100);
        TenantContext::scopeToBranch($sales);
        $sales = $sales->get()
            ->map(fn (Sale $sale) => [
                'source_type' => 'sale',
                'source_id' => (int) $sale->id,
                'reference' => $sale->reference,
                'description' => 'Credit sale',
                'amount' => (float) $sale->total,
                'date' => $sale->created_at?->toIso8601String(),
            ])->all();

        $payments = CustomerPayment::query()
            ->where('customer_id', $customer->id)
            ->where('status', 'confirmed')
            ->whereNotIn('id', $groupedPayments)
            ->orderByDesc('created_at')
            ->limit(100)
            ->get()
            ->map(fn (CustomerPayment $payment) => [
                'source_type' => 'payment',
                'source_id' => (int) $payment->id,
                'reference' => $payment->reference,
                'description' => 'Payment received',
                'amount' => -(float) $payment->amount,
                'date' => $payment->created_at?->toIso8601String(),
            ])->all();

        return array_merge($sales, $payments);
    }

    /** Session items that represent approved/final transactions only. */
    public static function visibleItems(CustomerSession $session)
    {
        return $session->items()->with('source')->orderBy('attached_at')->get()
            ->filter(function (CustomerSessionItem $item): bool {
                if ($item->source_type !== 'sale') {
                    return true;
                }

                return self::isApprovedSale($item->source);
            })
            ->values();
    }

    /** Customer ledger balance as of this session: positive = Deposit, negative = Receivable. */
    public static function ledgerBalance(int $sessionId): float
    {
        $balance = CustomerTransaction::query()
            ->where('customer_session_id', $sessionId)
            ->orderByDesc('id')
            ->value('balance_after');

        return round((float) $balance, 2);
    }

    /** @return array<string, float> */
    public static function ledgerTotals(int $sessionId): array
    {
        $query = CustomerTransaction::query()->where('customer_session_id', $sessionId);
        $balance = self::ledgerBalance($sessionId);

        return [
            'total_credit' => round((float) (clone $query)->sum('credit'), 2),
            'total_debit' => round((float) (clone $query)->sum('debit'), 2),
            'total_receivable' => $balance < 0 ? round(abs($balance), 2) : 0.0,
            'total_deposit_balance' => $balance > 0 ? $balance : 0.0,
            'ledger_balance' => $balance,
        ];
    }

    public function detail(CustomerSession $session): array
    {
        $items = self::visibleItems($session);
        $sales = (float) $items->where('transaction_type', 'sale')->sum('amount');
        $payments = (float) $items->where('transaction_type', 'payment')->sum('amount');
        $credit = (float) $items->where('transaction_type', 'sale')
            ->filter(fn (CustomerSessionItem $item) => $item->source?->payment_status === 'credit')
            ->sum('amount');
        $netBalance = (float) $items->sum(function (CustomerSessionItem $item) {
            return in_array($item->transaction_type, ['sale', 'manual_charge', 'refund'], true)
                ? -abs((float) $item->amount)
                : abs((float) $item->amount);
        });

        return [
            'session' => $session->present(),
            'items' => $items->map(fn (CustomerSessionItem $item) => $item->present())->all(),
            'report' => $session->report?->present(),
            'totals' => [
                'transactions' => $items->count(),
                'sales' => round($sales, 2),
                'credit' => round($credit, 2),
                'payments' => round(abs($payments), 2),
                'net' => round($sales + $payments, 2),
                'net_balance' => round($netBalance, 2),
                'ledger_balance' => self::ledgerBalance((int) $session->id),
            ],
        ];
    }

    public function attach(User $user, CustomerSession $session, array $data): CustomerSessionItem
    {
        $this->assertOpen($session);

        $type = (string) $data['source_type'];
        $sourceId = (int) $data['source_id'];
        [$model, $amount, $transactionType] = $this->resolveSource($type, $sourceId, $session);

        $existing = CustomerSessionItem::query()
            ->where('source_type', $type)
            ->where('source_id', $sourceId)
            ->first();
        if ($existing !== null) {
            throw new ApiException('ITEM_ALREADY_GROUPED', 'This transaction already belongs to a session.', 422);
        }

        $item = CustomerSessionItem::create([
            'business_id' => $session->business_id,
            'branch_id' => $session->branch_id,
            'customer_session_id' => $session->id,
            'source_type' => $type,
            'source_id' => $sourceId,
            'transaction_type' => $transactionType,
            'amount' => round($amount, 2),
            'currency' => $model->currency ?? null,
            'attached_by' => $user->id,
            'attached_at' => now(),
        ]);

        if ($model instanceof Sale) {
            $model->forceFill(['customer_session_id' => $session->id])->save();
            CustomerTransaction::query()->where('sale_id', $model->id)->update(['customer_session_id' => $session->id]);
        }
        if ($model instanceof CustomerPayment) {
            CustomerTransaction::query()->where('payment_id', $model->id)->update(['customer_session_id' => $session->id]);
        }
        if ($model instanceof CustomerTransaction) {
            $model->forceFill(['customer_session_id' => $session->id])->save();
        }
        if ($model instanceof CustomerDeposit) {
            $model->forceFill(['opened_session_id' => $session->id])->save();
        }

        AuditLog::record('customer_session.item_attached', 'customer_session', $session->id, [
            'source_type' => $type, 'source_id' => $sourceId, 'amount' => $item->amount,
        ]);

        return $item->load('source');
    }

    public function detach(User $user, CustomerSession $session, int $itemId): void
    {
        $this->assertOpen($session);

        $item = CustomerSessionItem::query()->whereKey($itemId)->firstOrFail();
        abort_unless((int) $item->customer_session_id === (int) $session->id, 404);

        $snapshot = $item->present();
        if ($item->source_type === 'sale') {
            Sale::query()->whereKey($item->source_id)->update(['customer_session_id' => null]);
            CustomerTransaction::query()->where('sale_id', $item->source_id)->update(['customer_session_id' => null]);
        }
        if ($item->source_type === 'payment') {
            CustomerTransaction::query()->where('payment_id', $item->source_id)->update(['customer_session_id' => null]);
        }
        if ($item->source_type === 'manual_charge') {
            CustomerTransaction::query()->whereKey($item->source_id)->update(['customer_session_id' => null]);
        }
        if ($item->source_type === 'refund' && ! \App\Models\Refund::query()->whereKey($item->source_id)->exists()) {
            CustomerTransaction::query()->whereKey($item->source_id)->update(['customer_session_id' => null]);
        }
        if ($item->source_type === 'deposit') {
            CustomerDeposit::query()->whereKey($item->source_id)->update(['opened_session_id' => null]);
            \App\Models\CustomerDepositLedgerEntry::query()
                ->where('customer_deposit_id', $item->source_id)
                ->update(['customer_session_id' => null]);
        }

        $item->delete();
        AuditLog::record('customer_session.item_detached', 'customer_session', $session->id, $snapshot);
    }

    public function close(User $user, CustomerSession $session, ?string $notes = null): CustomerSessionReport
    {
        $this->assertOpen($session);

        return DB::transaction(function () use ($user, $session, $notes) {
            $session = CustomerSession::query()->whereKey($session->id)->lockForUpdate()->firstOrFail();
            $items = self::visibleItems($session);

            $sales = (float) $items->where('transaction_type', 'sale')->sum('amount');
            $payments = (float) $items->where('transaction_type', 'payment')->sum('amount');
            $credit = (float) $items->where('transaction_type', 'sale')
                ->filter(fn (CustomerSessionItem $item) => $item->source?->payment_status === 'credit')
                ->sum('amount');

            $opening = (float) CustomerTransaction::query()
                ->where('customer_id', $session->customer_id)
                ->where('created_at', '<', $session->opened_at)
                ->selectRaw('COALESCE(SUM(credit - debit), 0) AS opening')
                ->value('opening');
            $closing = (float) (CustomerTransaction::query()
                ->where('customer_id', $session->customer_id)
                ->orderByDesc('id')
                ->value('balance_after') ?? $opening);

            $running = $opening;
            $lines = $items->map(function (CustomerSessionItem $item) use (&$running) {
                $delta = in_array($item->transaction_type, ['sale', 'manual_charge', 'refund'], true)
                    ? -abs((float) $item->amount)
                    : abs((float) $item->amount);
                $running += $delta;
                return [
                    'date' => $item->attached_at?->toIso8601String(),
                    'type' => $item->transaction_type,
                    'reference' => $item->source?->reference,
                    'description' => $item->source?->description ?? ucfirst($item->source_type),
                    'amount' => (float) $item->amount,
                    'running_balance' => round($running, 2),
                ];
            })->all();

            $revision = (int) (CustomerSessionReport::query()->where('customer_session_id', $session->id)->max('revision') ?? 0) + 1;
            $report = CustomerSessionReport::create([
                'business_id' => $session->business_id,
                'branch_id' => $session->branch_id,
                'customer_session_id' => $session->id,
                'report_no' => ReferenceGenerator::make('CSER'),
                'revision' => $revision,
                'period_from' => $items->min('attached_at') ?? $session->opened_at,
                'period_to' => $items->max('attached_at') ?? now(),
                'total_transactions' => $items->count(),
                'total_sales' => round($sales, 2),
                'total_credit' => round($credit, 2),
                'total_payments' => round(abs($payments), 2),
                'net_position' => round($sales + $payments, 2),
                'opening_balance' => round($opening, 2),
                'closing_balance' => round($closing, 2),
                'snapshot' => [
                    'customer' => [
                        'name' => $session->customer?->name,
                        'account_code' => $session->customer?->account_code,
                        'tier' => $session->customer?->tier,
                        'credit_limit' => (float) ($session->customer?->credit_limit ?? 0),
                    ],
                    'business' => $session->business?->name,
                    'branch' => $session->branch?->name,
                    'session' => $session->present(),
                    'prepared_by' => $user->name,
                    'generated_at' => now()->toIso8601String(),
                    'lines' => $lines,
                    'pending_approvals' => Sale::query()
                        ->whereIn('id', $items->where('source_type', 'sale')->pluck('source_id'))
                        ->where('requires_approval', true)
                        ->where('payment_status', 'pending')
                        ->count(),
                ],
                'generated_by' => $user->id,
                'generated_at' => now(),
            ]);

            $session->forceFill([
                'status' => 'closed',
                'closed_by' => $user->id,
                'closed_at' => now(),
                'notes' => $notes ?? $session->notes,
            ])->save();

            AuditLog::record('customer_session.closed', 'customer_session', $session->id, [
                'reference' => $report->report_no, 'totals' => $report->snapshot,
            ]);
            $this->notify(
                'customer_session.reopen',
                'customer.session_closed',
                'Customer session closed',
                sprintf('%s closed the session for %s.', $user->name, $session->customer?->name),
                ['customer_session_id' => $session->id, 'report_no' => $report->report_no],
                $session->branch_id,
                $user->id,
            );

            return $report;
        });
    }

    public function reopen(User $user, CustomerSession $session): CustomerSession
    {
        if ($session->status !== 'closed') {
            throw new ApiException('SESSION_NOT_CLOSED', 'Only a closed session can be reopened.', 422);
        }

        $alreadyOpen = CustomerSession::query()
            ->where('customer_id', $session->customer_id)
            ->where('status', 'open')
            ->whereKeyNot($session->id)
            ->first();
        if ($alreadyOpen !== null) {
            throw new ApiException(
                'SESSION_ALREADY_OPEN',
                sprintf('This customer already has an open session (%s).', $alreadyOpen->reference),
                422,
            );
        }

        $session->forceFill(['status' => 'open', 'closed_by' => null, 'closed_at' => null])->save();
        AuditLog::record('customer_session.reopened', 'customer_session', $session->id, []);
        $this->notify(
            'customer_session.view',
            'customer.session_reopened',
            'Customer session reopened',
            sprintf('%s reopened session %s.', $user->name, $session->reference),
            ['customer_session_id' => $session->id],
            $session->branch_id,
            $user->id,
        );

        return $session->fresh();
    }

    public function cancel(User $user, CustomerSession $session, string $reason): CustomerSession
    {
        $this->assertOpen($session);

        $session->forceFill([
            'status' => 'cancelled',
            'closed_by' => $user->id,
            'closed_at' => now(),
            'cancel_reason' => $reason,
        ])->save();

        AuditLog::record('customer_session.cancelled', 'customer_session', $session->id, ['reason' => $reason]);

        return $session->fresh();
    }

    private function assertOpen(CustomerSession $session): void
    {
        if ($session->status !== 'open') {
            throw new ApiException('SESSION_NOT_OPEN', 'This session is not open.', 422);
        }
    }

    /** @return array{0: mixed, 1: float, 2: string} */
    private function resolveSource(string $type, int $sourceId, CustomerSession $session): array
    {
        return match ($type) {
            'sale' => (function () use ($sourceId, $session) {
                $sale = Sale::query()->findOrFail($sourceId);
                abort_unless((int) $sale->customer_id === (int) $session->customer_id, 422, 'The sale belongs to a different customer.');
                abort_unless(self::isApprovedSale($sale), 422, 'Only approved sales can be grouped into a session.');
                return [$sale, (float) $sale->total, 'sale'];
            })(),
            'payment' => (function () use ($sourceId, $session) {
                $payment = CustomerPayment::query()->findOrFail($sourceId);
                abort_unless((int) $payment->customer_id === (int) $session->customer_id, 422, 'The payment belongs to a different customer.');
                abort_unless($payment->status === 'confirmed', 422, 'Only confirmed payments can be grouped into a session.');
                return [$payment, -(float) $payment->amount, 'payment'];
            })(),
            'manual_charge' => (function () use ($sourceId, $session) {
                $entry = CustomerTransaction::query()->findOrFail($sourceId);
                abort_unless((int) $entry->customer_id === (int) $session->customer_id, 422, 'The entry belongs to a different customer.');
                return [$entry, (float) $entry->debit, 'manual_charge'];
            })(),
            'refund' => (function () use ($sourceId, $session) {
                $entry = CustomerTransaction::query()->findOrFail($sourceId);
                abort_unless((int) $entry->customer_id === (int) $session->customer_id, 422, 'The entry belongs to a different customer.');
                return [$entry, -(float) $entry->credit, 'refund'];
            })(),
            'deposit' => (function () use ($sourceId, $session) {
                $deposit = CustomerDeposit::query()->findOrFail($sourceId);
                abort_unless((int) $deposit->customer_id === (int) $session->customer_id, 422, 'The deposit belongs to a different customer.');
                return [$deposit, (float) $deposit->amount, 'deposit'];
            })(),
            default => throw new ApiException('INVALID_SOURCE', 'Unsupported session item source.', 422),
        };
    }

    private function notify(
        string $permission,
        string $type,
        string $title,
        string $body,
        array $data,
        ?int $branchId,
        int $excludeUserId,
    ): void {
        $recipients = User::query()
            ->where('is_active', true)
            ->whereKeyNot($excludeUserId)
            ->get()
            ->filter(fn (User $user) => $user->can($permission))
            ->filter(fn (User $user) => $branchId === null || $user->hasBranchAccess($branchId));

        foreach ($recipients as $user) {
            Notification::notify((int) $user->id, $type, $title, $body, $data, $branchId);
        }
    }
}
