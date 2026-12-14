<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use App\Models\CustomerInvoice;
use App\Services\CustomerInvoiceService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class CustomerInvoiceController extends Controller
{
    public function __construct(private readonly CustomerInvoiceService $invoices)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('customer_invoice.view'), 403);

        $paginator = $this->invoices->list(
            $request->only(['customer_id', 'status', 'from', 'to']),
            (int) $request->query('per_page', 15),
        );

        return ApiResponse::paginator($paginator, map: fn (CustomerInvoice $invoice) => $invoice->present());
    }

    public function eligibleCredits(Request $request)
    {
        abort_unless($request->user()->can('customer_invoice.issue'), 403);

        $customer = Customer::query()->findOrFail((int) $request->query('customer_id'));

        return ApiResponse::success($this->invoices->eligibleCredits($customer));
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('customer_invoice.issue'), 403);

        $data = $request->validate([
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'customer_session_id' => ['nullable', 'integer', 'exists:customer_sessions,id'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.source_type' => ['required', 'in:sale,manual_charge'],
            'items.*.source_id' => ['required', 'integer'],
            'items.*.description' => ['nullable', 'string', 'max:255'],
            'items.*.amount' => ['nullable', 'numeric', 'min:0.01'],
            'due_date' => ['nullable', 'date'],
            'currency' => ['nullable', 'string', 'max:8'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'draft' => ['nullable', 'boolean'],
        ]);

        return ApiResponse::success(
            $this->invoices->issue($request->user(), $data)->present(true),
            'Customer invoice issued.',
        );
    }

    public function show(Request $request, int $invoice)
    {
        abort_unless($request->user()->can('customer_invoice.view'), 403);

        $model = CustomerInvoice::query()->with(['customer', 'items', 'receipts'])->findOrFail($invoice);

        return ApiResponse::success($model->present(true));
    }

    public function void(Request $request, int $invoice)
    {
        abort_unless($request->user()->can('customer_invoice.issue'), 403);

        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);
        $model = CustomerInvoice::query()->findOrFail($invoice);

        return ApiResponse::success($this->invoices->void($request->user(), $model, $data['reason'])->present(true), 'Invoice voided.');
    }

    public function document(Request $request, int $invoice)
    {
        abort_unless($request->user()->can('customer_invoice.view'), 403);

        $model = CustomerInvoice::query()->findOrFail($invoice);

        return ApiResponse::success($this->invoices->document($model));
    }
}
