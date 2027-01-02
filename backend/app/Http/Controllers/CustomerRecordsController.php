<?php

namespace App\Http\Controllers;

use App\Models\CustomerDeposit;
use App\Models\CustomerPayment;
use App\Models\CustomerReceipt;
use App\Models\CustomerTransaction;
use App\Models\Payment;
use App\Models\Refund;
use App\Support\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Collection;

/** Global, filterable record feeds backing the Customers Hub tabs. */
class CustomerRecordsController extends Controller
{
    public function payments(Request $request)
    {
        $this->authorize($request, ['customers.view', 'sales.view', 'customer_deposit.view']);

        $customerId = $request->filled('customer_id') ? (int) $request->query('customer_id') : null;
        $branchId = $request->filled('branch_id') ? (int) $request->query('branch_id') : \App\Support\TenantContext::branchId();
        $method = $request->query('method');
        $status = $request->query('status');
        $from = $request->query('from');
        $to = $request->query('to');

        $rows = collect();

        $effectiveStatus = $status ?: 'confirmed';
        $branchId ??= \App\Support\TenantContext::branchId();

        $customerPayments = CustomerPayment::query()
            ->with(['customer', 'invoice'])
            ->when($branchId !== null, fn ($q) => $q->whereHas('invoice', fn ($i) => $i->where('branch_id', $branchId)))
            ->when($customerId !== null, fn ($q) => $q->where('customer_id', $customerId))
            ->when($method, fn ($q) => $q->where('method', $method))
            ->where('status', $effectiveStatus)
            ->when($from, fn ($q) => $q->whereDate('created_at', '>=', $from))
            ->when($to, fn ($q) => $q->whereDate('created_at', '<=', $to))
            ->get()
            ->map(fn (CustomerPayment $p) => [
                'id' => (int) $p->id,
                'kind' => 'customer_payment',
                'reference' => $p->reference,
                'customer_id' => (int) $p->customer_id,
                'customer_name' => $p->customer?->name,
                'sale_id' => null,
                'sale_reference' => $p->invoice?->reference,
                'amount' => (float) $p->amount,
                'method' => $p->method,
                'source' => 'customer_payment',
                'status' => $p->status,
                'receipt_reference' => null,
                'bank_reference' => null,
                'notes' => $p->notes,
                'created_at' => $p->created_at?->toIso8601String(),
                'sort_at' => $p->created_at?->timestamp ?? 0,
            ]);

        $posPayments = Payment::query()
            ->with(['sale', 'customer', 'receipt'])
            ->when($customerId !== null, fn ($q) => $q->where('customer_id', $customerId))
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->when($method, fn ($q) => $q->where('method', $method))
            ->where('status', $effectiveStatus)
            ->when($from, fn ($q) => $q->whereDate('created_at', '>=', $from))
            ->when($to, fn ($q) => $q->whereDate('created_at', '<=', $to))
            ->get()
            ->map(fn (Payment $p) => [
                'id' => (int) $p->id,
                'kind' => 'pos_payment',
                'reference' => $p->reference,
                'customer_id' => $p->customer_id === null ? null : (int) $p->customer_id,
                'customer_name' => $p->customer?->name,
                'sale_id' => $p->sale_id === null ? null : (int) $p->sale_id,
                'sale_reference' => $p->sale?->reference,
                'amount' => (float) $p->amount,
                'method' => $p->method,
                'source' => $p->source ?? 'pos_sale',
                'status' => $p->status,
                'receipt_reference' => $p->receipt?->reference,
                'bank_reference' => $p->bank_reference,
                'notes' => $p->notes,
                'created_at' => $p->created_at?->toIso8601String(),
                'sort_at' => $p->created_at?->timestamp ?? 0,
            ]);

        $rows = $rows->concat($customerPayments)->concat($posPayments)
            ->sortByDesc('sort_at')->values()
            ->map(fn (array $row) => array_diff_key($row, ['sort_at' => true]));

        return ApiResponse::paginator($this->paginateCollection($rows, $request));
    }

    public function deposits(Request $request)
    {
        $this->authorize($request, ['customers.view', 'customer_deposit.view']);

        $paginator = CustomerDeposit::query()
            ->with(['customer', 'branch', 'receipts'])
            ->when($request->filled('customer_id'), fn ($q) => $q->where('customer_id', (int) $request->query('customer_id')))
            ->when($request->filled('branch_id'), fn ($q) => $q->where('branch_id', (int) $request->query('branch_id')))
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->query('status')))
            ->when($request->filled('from'), fn ($q) => $q->whereDate('created_at', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->whereDate('created_at', '<=', $request->query('to')))
            ->orderByDesc('id')
            ->paginate($this->perPage($request));

        return ApiResponse::paginator($paginator, map: fn (CustomerDeposit $d) => array_merge($d->present(), [
            'receipt_reference' => $d->receipts->firstWhere('type', 'deposit')?->reference,
        ]));
    }

    public function receipts(Request $request)
    {
        $this->authorize($request, ['customers.view', 'customer_deposit.view', 'sales.view']);

        $paginator = CustomerReceipt::query()
            ->with(['customer', 'payment', 'deposit', 'invoice'])
            ->when($request->filled('customer_id'), fn ($q) => $q->where('customer_id', (int) $request->query('customer_id')))
            ->when($request->filled('branch_id'), fn ($q) => $q->where('branch_id', (int) $request->query('branch_id')))
            ->when($request->filled('type'), fn ($q) => $q->where('type', $request->query('type')))
            ->when($request->filled('from'), fn ($q) => $q->whereDate('receipt_date', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->whereDate('receipt_date', '<=', $request->query('to')))
            ->orderByDesc('id')
            ->paginate($this->perPage($request));

        return ApiResponse::paginator($paginator, map: fn (CustomerReceipt $r) => array_merge($r->present(), [
            'payment_reference' => $r->payment?->reference,
            'invoice_reference' => $r->invoice?->reference,
        ]));
    }

    public function refunds(Request $request)
    {
        $this->authorize($request, ['customers.view', 'sales.view']);

        $paginator = Refund::query()
            ->with(['sale.customer', 'customer', 'creator', 'approver'])
            ->when($request->filled('customer_id'), fn ($q) => $q->where(function ($w) use ($request) {
                $w->where('customer_id', (int) $request->query('customer_id'))
                    ->orWhereHas('sale', fn ($s) => $s->where('customer_id', (int) $request->query('customer_id')));
            }))
            ->when($request->filled('branch_id'), fn ($q) => $q->where('branch_id', (int) $request->query('branch_id')))
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->query('status')))
            ->when($request->filled('from'), fn ($q) => $q->whereDate('created_at', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->whereDate('created_at', '<=', $request->query('to')))
            ->orderByDesc('id')
            ->paginate($this->perPage($request));

        return ApiResponse::paginator($paginator, map: fn (Refund $r) => [
            'id' => (int) $r->id,
            'reference' => $r->reference,
            'sale_id' => $r->sale_id === null ? null : (int) $r->sale_id,
            'sale_reference' => $r->sale?->reference,
            'customer_id' => $r->customer_id ?? $r->sale?->customer_id,
            'customer_name' => $r->customer?->name ?? $r->sale?->customer?->name,
            'customer_session_id' => $r->customer_session_id,
            'branch_id' => $r->branch_id === null ? null : (int) $r->branch_id,
            'total' => (float) $r->total,
            'reason' => $r->reason,
            'type' => $r->type,
            'status' => $r->status,
            'created_by_name' => $r->creator?->name,
            'approved_by_name' => $r->approver?->name,
            'created_at' => $r->created_at?->toIso8601String(),
        ]);
    }

    public function ledger(Request $request)
    {
        $this->authorize($request, ['customers.view', 'finance.view']);

        $query = CustomerTransaction::query()
            ->with(['customer', 'sale', 'posPayment'])
            ->when($request->filled('customer_id'), fn ($q) => $q->where('customer_id', (int) $request->query('customer_id')))
            ->when($request->filled('type'), fn ($q) => $q->where('type', $request->query('type')))
            ->when($request->filled('from'), fn ($q) => $q->whereDate('created_at', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->whereDate('created_at', '<=', $request->query('to')));
        if (\App\Support\TenantContext::hasBranch()) {
            $bid = \App\Support\TenantContext::branchId();
            $query->where(fn ($q) => $q->whereHas('sale', fn ($s) => $s->where('branch_id', $bid))
                ->orWhereHas('session', fn ($s) => $s->where('branch_id', $bid)));
        }
        $paginator = $query->orderByDesc('id')->paginate($this->perPage($request));

        return ApiResponse::paginator($paginator, map: fn (CustomerTransaction $t) => [
            'id' => (int) $t->id,
            'customer_id' => (int) $t->customer_id,
            'customer_name' => $t->customer?->name,
            'type' => $t->type,
            'description' => $t->description,
            'reference' => $t->reference,
            'debit' => (float) $t->debit,
            'credit' => (float) $t->credit,
            'balance_after' => (float) $t->balance_after,
            'sale_id' => $t->sale_id === null ? null : (int) $t->sale_id,
            'sale_reference' => $t->sale?->reference,
            'payment_id' => $t->payment_id === null ? null : (int) $t->payment_id,
            'pos_payment_id' => $t->pos_payment_id === null ? null : (int) $t->pos_payment_id,
            'pos_payment_reference' => $t->posPayment?->reference,
            'created_by' => $t->created_by === null ? null : (int) $t->created_by,
            'created_at' => $t->created_at?->toIso8601String(),
        ]);
    }

    public function ledgerStats(Request $request): array
    {
        $this->authorize($request, ['customers.view', 'finance.view']);

        return ApiResponse::success(app(\App\Services\CustomerLedgerStatsService::class)->stats(
            $request->filled('customer_id') ? (int) $request->query('customer_id') : null,
            $request->filled('branch_id') ? (int) $request->query('branch_id') : \App\Support\TenantContext::branchId(),
            $request->filled('from') ? (string) $request->query('from') : null,
            $request->filled('to') ? (string) $request->query('to') : null,
        ));
    }

    private function authorize(Request $request, array $permissions): void
    {
        $user = $request->user();
        foreach ($permissions as $permission) {
            if ($user->can($permission)) {
                return;
            }
        }
        abort(403);
    }

    private function perPage(Request $request): int
    {
        return min(max((int) $request->query('per_page', 15), 1), 100);
    }

    private function paginateCollection(Collection $rows, Request $request): LengthAwarePaginator
    {
        $perPage = min(max((int) $request->query('per_page', 15), 1), 100);
        $page = max((int) $request->query('page', 1), 1);

        return new LengthAwarePaginator(
            $rows->forPage($page, $perPage)->values(),
            $rows->count(),
            $perPage,
            $page,
        );
    }
}
