<?php

namespace App\Http\Controllers;

use App\Models\CustomerPayment;
use App\Models\Payment;
use App\Models\User;
use App\Support\ApiResponse;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;

/** Payments received and documented by a sales representative. */
class StaffPaymentController extends Controller
{
    /** @return array{from: ?string, to: ?string, method: ?string, status: ?string} */
    private function filters(Request $request): array
    {
        $data = $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'method' => ['nullable', 'string', 'max:40'],
            'status' => ['nullable', 'string', 'max:40'],
        ]);

        return [
            'from' => $data['from'] ?? null,
            'to' => $data['to'] ?? null,
            'method' => $data['method'] ?? null,
            'status' => $data['status'] ?? null,
        ];
    }

    /** @param array{from: ?string, to: ?string, method: ?string, status: ?string} $filters
     *  @return Builder<Payment> */
    private function posScope(int $staffId, array $filters): Builder
    {
        $query = Payment::query()
            ->with(['sale', 'customer', 'receipt', 'creator'])
            ->where(fn ($q) => $q->where('created_by', $staffId)->orWhere('confirmed_by', $staffId))
            ->when($filters['from'], fn ($q, $v) => $q->whereDate('created_at', '>=', $v))
            ->when($filters['to'], fn ($q, $v) => $q->whereDate('created_at', '<=', $v))
            ->when($filters['method'], fn ($q, $v) => $q->where('method', $v))
            ->when($filters['status'], fn ($q, $v) => $q->where('status', $v));

        \App\Support\TenantContext::scopeToBranch($query, 'payments.branch_id');

        return $query;
    }

    /** @param array{from: ?string, to: ?string, method: ?string, status: ?string} $filters
     *  @return Builder<CustomerPayment> */
    private function customerScope(int $staffId, array $filters): Builder
    {
        return CustomerPayment::query()
            ->with(['customer', 'invoice'])
            ->where(fn ($q) => $q->where('recorded_by', $staffId)->orWhere('confirmed_by', $staffId))
            ->when($filters['from'], fn ($q, $v) => $q->whereDate('created_at', '>=', $v))
            ->when($filters['to'], fn ($q, $v) => $q->whereDate('created_at', '<=', $v))
            ->when($filters['method'], fn ($q, $v) => $q->where('method', $v))
            ->when($filters['status'], fn ($q, $v) => $q->where('status', $v));
    }

    /** @return Collection<int, array<string, mixed>> */
    private function records(Request $request, int $staffId): Collection
    {
        User::query()->findOrFail($staffId);
        $filters = $this->filters($request);

        $pos = $this->posScope($staffId, $filters)->orderByDesc('created_at')->get()
            ->map(fn (Payment $p) => [
                'id' => 'pos-'.$p->id,
                'key' => 'pos-'.$p->id,
                'kind' => 'POS payment',
                'reference' => $p->reference,
                'sale_reference' => $p->sale?->reference,
                'sale_id' => $p->sale_id,
                'customer_name' => $p->customer?->name ?? 'Walk-in',
                'method' => $p->method,
                'source' => $p->source ?? 'pos_sale',
                'amount' => round((float) $p->amount, 2),
                'currency' => $p->currency ?? 'NGN',
                'status' => $p->status,
                'bank_reference' => $p->bank_reference,
                'cash_received' => $p->cash_received === null ? null : round((float) $p->cash_received, 2),
                'change_due' => round((float) $p->change_due, 2),
                'notes' => $p->notes,
                'receipt_id' => $p->receipt?->id,
                'receipt_reference' => $p->receipt?->reference,
                'recorded_by' => $p->creator?->name,
                'created_at' => $p->created_at?->toIso8601String(),
                'confirmed_at' => $p->confirmed_at?->toIso8601String(),
            ]);

        $customer = $this->customerScope($staffId, $filters)->orderByDesc('created_at')->get()
            ->map(fn (CustomerPayment $p) => [
                'id' => 'customer-'.$p->id,
                'key' => 'customer-'.$p->id,
                'kind' => 'Customer receipt',
                'reference' => $p->reference,
                'sale_reference' => $p->invoice?->reference,
                'sale_id' => null,
                'customer_name' => $p->customer?->name ?? '—',
                'method' => $p->method,
                'source' => 'customer_payment',
                'amount' => round((float) $p->amount, 2),
                'currency' => 'NGN',
                'status' => $p->status,
                'bank_reference' => null,
                'cash_received' => null,
                'change_due' => 0,
                'notes' => $p->notes,
                'receipt_id' => null,
                'receipt_reference' => null,
                'recorded_by' => null,
                'created_at' => $p->created_at?->toIso8601String(),
                'confirmed_at' => $p->confirmed_at?->toIso8601String(),
            ]);

        return $pos->concat($customer)->sortByDesc('created_at')->values();
    }

    private function authorizeStaffRecord(Request $request, int $staff): void
    {
        $actor = $request->user();
        if ((int) $staff === (int) $actor->id) {
            abort_unless($actor->canAny(['sales.view', 'staff.view']), 403);
            return;
        }

        abort_unless($actor->canAny(['staff.view', 'store.manage']), 403);
    }

    public function index(Request $request, int $staff)
    {
        $this->authorizeStaffRecord($request, $staff);

        return ApiResponse::success($this->records($request, $staff)->all());
    }

    public function summary(Request $request, int $staff)
    {
        $this->authorizeStaffRecord($request, $staff);
        $rows = $this->records($request, $staff);

        return ApiResponse::success([
            'total_payments' => $rows->count(),
            'total_received' => round((float) $rows->sum('amount'), 2),
            'cash_received' => round((float) $rows->where('method', 'cash')->sum('amount'), 2),
            'digital_received' => round((float) $rows->where('method', '!=', 'cash')->sum('amount'), 2),
            'receipts_documented' => $rows->filter(fn ($row) => ! empty($row['receipt_reference']))->count(),
            'change_due' => round((float) $rows->sum('change_due'), 2),
        ]);
    }
}
