<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use App\Services\CustomerLedgerService;
use App\Models\AuditLog;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class CustomerPaymentController extends Controller
{
    public function __construct(private readonly CustomerLedgerService $ledger)
    {
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('customers.credit'), 403);

        $data = $request->validate([
            'customer_id' => ['required', 'integer'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'method' => ['required', 'string', 'max:30'],
            'reference' => ['nullable', 'string', 'max:100'],
            'notes' => ['nullable', 'string', 'max:255'],
            'customer_invoice_id' => ['nullable', 'integer', 'exists:customer_invoices,id'],
            'customer_session_id' => ['nullable', 'integer', 'exists:customer_sessions,id'],
        ]);

        $customer = Customer::query()->findOrFail($data['customer_id']);

        [$payment] = $this->ledger->recordPayment(
            $customer,
            (float) $data['amount'],
            $data['method'],
            $data['reference'] ?? null,
            $data['notes'] ?? null,
            isset($data['customer_invoice_id']) ? (int) $data['customer_invoice_id'] : null,
            isset($data['customer_session_id']) ? (int) $data['customer_session_id'] : null,
        );

        AuditLog::record('customer.payment', 'customer', $customer->id, [
            'amount' => $payment->amount,
            'method' => $payment->method,
            'status' => $payment->status,
        ]);

        return ApiResponse::success(
            ['id' => $payment->id, 'status' => $payment->status],
            $payment->status === 'confirmed' ? 'Payment recorded.' : 'Payment queued for confirmation.',
        );
    }

    public function confirm(Request $request, int $payment)
    {
        abort_unless($request->user()->canAny(['finance.payment_approve', 'customers.credit']), 403);

        $model = \App\Models\CustomerPayment::query()->findOrFail($payment);
        [$confirmed, $transaction, $receipt] = $this->ledger->confirmPayment($model, $request->user());

        return ApiResponse::success([
            'id' => (int) $confirmed->id,
            'status' => $confirmed->status,
            'receipt_id' => (int) $receipt->id,
            'receipt_reference' => $receipt->reference,
            'ledger_id' => (int) $transaction->id,
        ], 'Payment confirmed and receipt generated.');
    }
}