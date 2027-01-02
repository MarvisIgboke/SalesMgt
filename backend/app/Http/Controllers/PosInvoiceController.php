<?php

namespace App\Http\Controllers;

use App\Models\FinanceApproval;
use App\Models\PosInvoice;
use App\Services\FinanceApprovalService;
use App\Services\PosInvoiceService;
use App\Services\PosService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class PosInvoiceController extends Controller
{
    public function __construct(
        private readonly PosInvoiceService $invoices,
        private readonly PosService $pos,
        private readonly FinanceApprovalService $finance,
    ) {
    }

    private function authorize(Request $request, array $permissions): void
    {
        $user = $request->user();
        abort_unless(collect($permissions)->contains(fn (string $permission) => $user->can($permission)), 403);
    }

    private function scopedInvoice(int $id): PosInvoice
    {
        $query = PosInvoice::query();
        \App\Support\TenantContext::scopeToBranch($query);

        return $query->findOrFail($id);
    }

    public function index(Request $request)
    {
        $this->authorize($request, ['sales.create', 'sales.view', 'finance.view']);

        $query = PosInvoice::query()
            ->with(['customer', 'branch', 'issuer', 'approver', 'sale'])
            ->when($request->filled('branch_id'), fn ($q) => $q->where('branch_id', (int) $request->query('branch_id')));

        \App\Support\TenantContext::scopeToBranch($query);

        $paginator = $query
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->query('status')))
            ->when($request->filled('customer_id'), fn ($q) => $q->where('customer_id', (int) $request->query('customer_id')))
            ->when($request->filled('from'), fn ($q) => $q->whereDate('issue_date', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->whereDate('issue_date', '<=', $request->query('to')))
            ->orderByDesc('id')
            ->paginate(min(max((int) $request->query('per_page', 20), 1), 100));

        return ApiResponse::paginator($paginator, map: fn (PosInvoice $invoice) => $invoice->present());
    }

    public function store(Request $request)
    {
        $this->authorize($request, ['sales.create']);

        $data = $request->validate([
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'reference' => ['nullable', 'string', 'max:120'],
            'due_date' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ]);

        $cart = $this->pos->resolveCart($request->input('reference'), $request->user(), $this->branchId($request));

        return ApiResponse::success(
            $this->invoices->issue($request->user(), $cart, $data)->present(true),
            'Invoice issued and sent to finance for approval.',
        );
    }

    public function show(Request $request, int $invoice)
    {
        $this->authorize($request, ['sales.create', 'sales.view', 'finance.view']);

        $model = $this->scopedInvoice($invoice)->load(['customer', 'branch', 'issuer', 'approver', 'sale', 'items']);

        return ApiResponse::success($model->present(true));
    }

    public function document(Request $request, int $invoice)
    {
        $this->authorize($request, ['sales.create', 'sales.view', 'finance.view']);

        $model = $this->scopedInvoice($invoice);

        return ApiResponse::success($this->invoices->document($model));
    }

    public function approve(Request $request, int $invoice)
    {
        abort_unless($request->user()->can('finance.payment_approve'), 403);

        $data = $request->validate([
            'payment_method' => ['required', 'in:'.implode(',', PosInvoiceService::PAYMENT_METHODS)],
            'notes' => ['nullable', 'string', 'max:2000'],
        ]);

        $model = $this->scopedInvoice($invoice);
        $approval = FinanceApproval::query()
            ->where('subject_type', 'pos_invoice')
            ->where('subject_id', $model->id)
            ->where('status', 'pending')
            ->first();

        if ($approval === null) {
            return ApiResponse::success(
                $this->invoices->approve($model, $request->user(), $data['payment_method'], $data['notes'] ?? null)->present(true),
                'Invoice approved, stock deducted and sale recorded.',
            );
        }

        $approval->forceFill([
            'new_values' => array_merge($approval->new_values ?? [], ['payment_method' => $data['payment_method']]),
        ])->save();

        return ApiResponse::success(
            $this->finance->decide($approval, 'approved', $request->user(), $data['notes'] ?? null)->present(),
            'Invoice approved, stock deducted and sale recorded.',
        );
    }

    public function reject(Request $request, int $invoice)
    {
        abort_unless($request->user()->can('finance.payment_approve'), 403);

        $data = $request->validate(['reason' => ['nullable', 'string', 'max:2000']]);

        $model = $this->scopedInvoice($invoice);
        $approval = FinanceApproval::query()
            ->where('subject_type', 'pos_invoice')
            ->where('subject_id', $model->id)
            ->where('status', 'pending')
            ->first();

        if ($approval === null) {
            return ApiResponse::success(
                $this->invoices->reject($model, $request->user(), $data['reason'] ?? null)->present(true),
                'Invoice rejected.',
            );
        }

        return ApiResponse::success(
            $this->finance->decide($approval, 'rejected', $request->user(), $data['reason'] ?? null)->present(),
            'Invoice rejected.',
        );
    }
}
