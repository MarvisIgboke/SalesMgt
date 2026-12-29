<?php

namespace App\Http\Controllers;

use App\Models\Supplier;
use App\Models\SupplierCreditNote;
use App\Models\SupplierInvoice;
use App\Models\SupplierPayment;
use App\Models\SupplierReceipt;
use App\Services\SupplierPayableService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class SupplierPayableController extends Controller
{
    public function __construct(private readonly SupplierPayableService $payables)
    {
    }

    // ------------------------------------------------------------- invoices

    public function invoices(Request $request)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve']), 403);

        $paginator = SupplierInvoice::query()
            ->with(['supplier', 'items'])
            ->when($request->filled('supplier_id'), fn ($q) => $q->where('supplier_id', (int) $request->query('supplier_id')))
            ->when($request->filled('purchase_order_id'), fn ($q) => $q->where('purchase_order_id', (int) $request->query('purchase_order_id')))
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->query('status')))
            ->when($request->filled('from'), fn ($q) => $q->whereDate('issue_date', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->whereDate('issue_date', '<=', $request->query('to')))
            ->orderByDesc('id')
            ->paginate((int) $request->query('per_page', 15));

        return ApiResponse::paginator($paginator, map: fn (SupplierInvoice $invoice) => $invoice->present());
    }

    public function createInvoice(Request $request)
    {
        abort_unless($request->user()->can('purchases.create'), 403);

        $data = $request->validate([
            'supplier_id' => ['required', 'integer', 'exists:suppliers,id'],
            'purchase_order_id' => ['required', 'integer', 'exists:purchase_orders,id'],
            'invoice_number' => ['nullable', 'string', 'max:80'],
            'source' => ['nullable', 'in:manual,goods_receipt,purchase_order'],
            'source_reference' => ['nullable', 'string', 'max:80'],
            'issue_date' => ['nullable', 'date'],
            'due_date' => ['nullable', 'date'],
            'currency' => ['nullable', 'string', 'max:8'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'attachment_path' => ['nullable', 'string', 'max:255'],
            'items' => ['nullable', 'array'],
            'items.*.product_id' => ['nullable', 'integer'],
            'items.*.source_type' => ['nullable', 'in:goods_receipt_item,purchase_item'],
            'items.*.source_id' => ['nullable', 'integer'],
            'items.*.sku' => ['nullable', 'string', 'max:80'],
            'items.*.description' => ['nullable', 'string', 'max:255'],
            'items.*.quantity' => ['nullable', 'numeric', 'min:0.01'],
            'items.*.unit_price' => ['nullable', 'numeric', 'min:0'],
            'items.*.tax_rate' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'items.*.discount' => ['nullable', 'numeric', 'min:0'],
        ]);

        return ApiResponse::success(
            $this->payables->createInvoice($request->user(), $data)->present(true),
            'Supplier invoice generated from PO and posted to the ledger.',
        );
    }

    public function purchaseItems(Request $request)
    {
        abort_unless($request->user()->can('purchases.create'), 403);

        $data = $request->validate([
            'supplier_id' => ['required', 'integer', 'exists:suppliers,id'],
            'purchase_order_id' => ['required', 'integer', 'exists:purchase_orders,id'],
        ]);

        return ApiResponse::success($this->payables->purchaseItemsForInvoice(
            (int) $data['supplier_id'],
            isset($data['purchase_order_id']) ? (int) $data['purchase_order_id'] : null,
        ));
    }

    public function showInvoice(Request $request, int $invoice)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve']), 403);

        $model = SupplierInvoice::query()->with(['supplier', 'items', 'business', 'branch'])->findOrFail($invoice);
        $data = $model->present(true);
        $data['payment_history'] = $this->payables->invoicePayments($model);

        return ApiResponse::success($data);
    }

    public function submitInvoice(Request $request, int $invoice)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve']), 403);

        $model = SupplierInvoice::query()->findOrFail($invoice);

        return ApiResponse::success(
            $this->payables->submitInvoice($request->user(), $model)->present(),
            'Invoice submitted for approval.',
        );
    }

    public function approveInvoice(Request $request, int $invoice)
    {
        abort_unless($request->user()->canAny(['purchases.approve', 'finance.payment_approve']), 403);

        $model = SupplierInvoice::query()->findOrFail($invoice);

        return ApiResponse::success(
            $this->payables->approveInvoice($request->user(), $model)->present(),
            'Invoice approved and posted to the ledger.',
        );
    }

    public function rejectInvoice(Request $request, int $invoice)
    {
        abort_unless($request->user()->canAny(['purchases.approve', 'finance.payment_approve']), 403);

        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);
        $model = SupplierInvoice::query()->findOrFail($invoice);

        return ApiResponse::success(
            $this->payables->rejectInvoice($request->user(), $model, $data['reason'])->present(),
            'Invoice returned to draft.',
        );
    }

    public function invoiceDocument(Request $request, int $invoice)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve']), 403);

        return ApiResponse::success($this->payables->invoiceDocument(SupplierInvoice::query()->findOrFail($invoice)));
    }

    public function invoicePayments(Request $request, int $invoice)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve']), 403);

        return ApiResponse::success($this->payables->invoicePayments(SupplierInvoice::query()->findOrFail($invoice)));
    }

    // ------------------------------------------------------------- payments

    public function payments(Request $request)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve']), 403);

        $paginator = SupplierPayment::query()
            ->with(['supplier', 'allocations'])
            ->when($request->filled('supplier_id'), fn ($q) => $q->where('supplier_id', (int) $request->query('supplier_id')))
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->query('status')))
            ->when($request->filled('from'), fn ($q) => $q->whereDate('payment_date', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->whereDate('payment_date', '<=', $request->query('to')))
            ->orderByDesc('id')
            ->paginate((int) $request->query('per_page', 15));

        return ApiResponse::paginator($paginator, map: fn (SupplierPayment $payment) => $payment->present());
    }

    public function recordPayment(Request $request)
    {
        abort_unless($request->user()->canAny(['suppliers.payment', 'purchases.create']), 403);

        $data = $request->validate([
            'supplier_id' => ['required', 'integer', 'exists:suppliers,id'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'payment_date' => ['nullable', 'date'],
            'method' => ['nullable', 'string', 'max:30'],
            'bank_reference' => ['nullable', 'string', 'max:100'],
            'currency' => ['nullable', 'string', 'max:8'],
            'notes' => ['nullable', 'string', 'max:500'],
            'attachment' => ['nullable', 'file', 'max:5120'],
            'attachment_path' => ['nullable', 'string', 'max:255'],
            'allocations' => ['nullable', 'array'],
            'allocations.*.supplier_invoice_id' => ['required_with:allocations', 'integer', 'exists:supplier_invoices,id'],
            'allocations.*.amount' => ['required_with:allocations', 'numeric', 'min:0.01'],
        ]);

        if ($request->hasFile('attachment')) {
            $data['attachment_path'] = '/storage/'.$request->file('attachment')->store('payment-documents', 'public');
        }

        return ApiResponse::success(
            $this->payables->recordPayment($request->user(), $data)->present(true),
            'Payment recorded.',
        );
    }

    public function showPayment(Request $request, int $payment)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve']), 403);

        return ApiResponse::success(
            SupplierPayment::query()->with('allocations')->findOrFail($payment)->present(true)
        );
    }

    public function allocate(Request $request, int $payment)
    {
        abort_unless($request->user()->can('purchases.create'), 403);

        $data = $request->validate([
            'allocations' => ['required', 'array'],
            'allocations.*.supplier_invoice_id' => ['required', 'integer', 'exists:supplier_invoices,id'],
            'allocations.*.amount' => ['required', 'numeric', 'min:0.01'],
        ]);

        return ApiResponse::success(
            $this->payables->allocate($request->user(), SupplierPayment::query()->findOrFail($payment), $data['allocations'])->present(true),
            'Payment allocations saved.',
        );
    }

    public function confirmPayment(Request $request, int $payment)
    {
        abort_unless($request->user()->canAny(['purchases.approve', 'finance.payment_approve']), 403);

        [$paymentModel, $ledger, $receipt] = $this->payables->confirmPayment(
            $request->user(), SupplierPayment::query()->findOrFail($payment),
        );

        return ApiResponse::success([
            'payment' => $paymentModel->present(true),
            'ledger' => $ledger->present(),
            'receipt' => $receipt->present(),
        ], 'Payment confirmed and receipt generated.');
    }

    public function rejectPayment(Request $request, int $payment)
    {
        abort_unless($request->user()->canAny(['purchases.approve', 'finance.payment_approve']), 403);

        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);

        return ApiResponse::success(
            $this->payables->rejectPayment($request->user(), SupplierPayment::query()->findOrFail($payment), $data['reason'])->present(),
            'Payment rejected.',
        );
    }

    public function receiptDocument(Request $request, int $receipt)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve']), 403);

        return ApiResponse::success($this->payables->receiptDocument(SupplierReceipt::query()->findOrFail($receipt)));
    }

    // --------------------------------------------------------- credit notes

    public function creditNotes(Request $request)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve']), 403);

        $paginator = SupplierCreditNote::query()
            ->with('supplier')
            ->when($request->filled('supplier_id'), fn ($q) => $q->where('supplier_id', (int) $request->query('supplier_id')))
            ->orderByDesc('id')
            ->paginate((int) $request->query('per_page', 15));

        return ApiResponse::paginator($paginator, map: fn (SupplierCreditNote $note) => $note->present());
    }

    public function createCreditNote(Request $request)
    {
        abort_unless($request->user()->can('purchases.create'), 403);

        $data = $request->validate([
            'supplier_id' => ['required', 'integer', 'exists:suppliers,id'],
            'supplier_invoice_id' => ['nullable', 'integer', 'exists:supplier_invoices,id'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'issue_date' => ['nullable', 'date'],
            'reason' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->payables->createCreditNote($request->user(), $data)->present(),
            'Credit note created as draft.',
        );
    }

    public function approveCreditNote(Request $request, int $note)
    {
        abort_unless($request->user()->canAny(['purchases.approve', 'finance.payment_approve']), 403);

        return ApiResponse::success(
            $this->payables->approveCreditNote($request->user(), SupplierCreditNote::query()->findOrFail($note))->present(),
            'Credit note approved.',
        );
    }

    public function poPayments(Request $request, int $order)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve', 'suppliers.payment', 'audit.view']), 403);

        $invoiceIds = SupplierInvoice::query()->where('purchase_order_id', $order)->pluck('id')->all();
        $entries = \App\Models\SupplierLedgerEntry::query()
            ->with(['supplier', 'payment', 'receipt'])
            ->where(function ($q) use ($order, $invoiceIds) {
                $q->where('purchase_order_id', $order)
                    ->orWhereIn('supplier_invoice_id', $invoiceIds);
            })
            ->where('credit', '>', 0)
            ->orderByDesc('id')
            ->paginate(min(max((int) $request->query('per_page', 15), 1), 100));

        $rows = $entries->getCollection()->map(fn (\App\Models\SupplierLedgerEntry $entry) => [
            'id' => (int) ($entry->supplier_payment_id ?: $entry->id),
            'reference' => $entry->reference,
            'supplier_name' => $entry->supplier?->name,
            'amount' => (float) $entry->credit,
            'method' => $entry->payment?->method ?? 'credit_note',
            'paid_at' => $entry->entry_date?->toIso8601String(),
        ])->keyBy('reference');

        $seen = $rows->keys()->all();
        foreach (SupplierPayment::query()->with('supplier')->where('purchase_order_id', $order)->get() as $payment) {
            if (in_array($payment->reference, $seen, true)) {
                continue;
            }
            $rows->put($payment->reference, [
                'id' => (int) $payment->id,
                'reference' => $payment->reference,
                'supplier_name' => $payment->supplier?->name,
                'amount' => (float) $payment->amount,
                'method' => $payment->method,
                'paid_at' => $payment->payment_date?->toIso8601String(),
            ]);
        }

        $entries->setCollection($rows->values()->sortByDesc('paid_at')->values());

        return ApiResponse::paginator($entries);
    }

    public function poLedger(Request $request, int $order)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve', 'audit.view']), 403);

        $invoiceIds = SupplierInvoice::query()->where('purchase_order_id', $order)->pluck('id')->all();
        $entries = \App\Models\SupplierLedgerEntry::query()
            ->where(function ($q) use ($order, $invoiceIds) {
                $q->where('purchase_order_id', $order)
                    ->orWhereIn('supplier_invoice_id', $invoiceIds);
            })
            ->orderBy('entry_date')->orderBy('id')
            ->limit(500)->get();

        $rows = $entries->map(fn (\App\Models\SupplierLedgerEntry $entry) => [
            'id' => 'ledger-'.$entry->id,
            'type' => $entry->type,
            'reference' => $entry->reference,
            'description' => $entry->description,
            'debit' => (float) $entry->debit,
            'credit' => (float) $entry->credit,
            'balance' => (float) $entry->balance_after,
            'amount' => (float) $entry->debit - (float) $entry->credit,
            'date' => $entry->entry_date?->toIso8601String(),
        ])->values()->all();

        $seen = array_column($rows, 'reference');
        foreach (SupplierPayment::query()->where('purchase_order_id', $order)->get() as $payment) {
            if (in_array($payment->reference, $seen, true)) {
                continue;
            }
            $rows[] = [
                'id' => 'payment-'.$payment->id,
                'type' => 'payment',
                'reference' => $payment->reference,
                'description' => 'Payment '.$payment->reference,
                'debit' => 0.0,
                'credit' => (float) $payment->amount,
                'balance' => 0.0,
                'amount' => -(float) $payment->amount,
                'date' => $payment->payment_date?->toIso8601String(),
            ];
        }

        usort($rows, fn (array $a, array $b) => strcmp((string) ($a['date'] ?? ''), (string) ($b['date'] ?? '')));

        return ApiResponse::success($rows);
    }

    // -------------------------------------------------------------- ledger

    public function ledger(Request $request, int $supplier)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve', 'audit.view']), 403);

        $model = Supplier::query()->findOrFail($supplier);

        return ApiResponse::paginator(
            $this->payables->ledger($model, $request->only(['type', 'from', 'to']), (int) $request->query('per_page', 15)),
            map: fn ($entry) => $entry->present(),
        );
    }

    public function statement(Request $request, int $supplier)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve', 'audit.view']), 403);

        $model = Supplier::query()->findOrFail($supplier);

        return ApiResponse::success($this->payables->statement(
            $model,
            $request->filled('from') ? $request->query('from') : null,
            $request->filled('to') ? $request->query('to') : null,
        ));
    }

    public function payableSheet(Request $request, int $supplier)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve', 'audit.view']), 403);

        $model = Supplier::query()->findOrFail($supplier);

        return ApiResponse::success($this->payables->payableSheet(
            $model,
            $request->filled('from') ? (string) $request->query('from') : null,
            $request->filled('to') ? (string) $request->query('to') : null,
        ));
    }
}
