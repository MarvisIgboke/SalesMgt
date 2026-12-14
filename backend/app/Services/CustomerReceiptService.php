<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\CustomerPayment;
use App\Models\CustomerReceipt;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;

class CustomerReceiptService
{
    /** Generate (once) the receipt for a confirmed customer payment. */
    public function forPayment(CustomerPayment $payment, ?User $user = null): CustomerReceipt
    {
        $payment->loadMissing(['customer', 'invoice']);

        $existing = CustomerReceipt::query()
            ->where('customer_payment_id', $payment->id)
            ->first();

        if ($existing !== null) {
            return $existing;
        }

        $receipt = CustomerReceipt::create([
            'business_id' => TenantContext::businessId() ?? (int) $payment->business_id,
            'branch_id' => TenantContext::branchId(),
            'customer_id' => $payment->customer_id,
            'customer_invoice_id' => $payment->customer_invoice_id,
            'customer_payment_id' => $payment->id,
            'reference' => ReferenceGenerator::make('RCP'),
            'receipt_date' => ($payment->confirmed_at ?? now())->toDateString(),
            'amount' => (float) $payment->amount,
            'method' => $payment->method,
            'currency' => $payment->customer?->account?->currency ?? null,
            'payee_name' => $payment->customer?->name,
            'issued_by' => $user?->id ?? $payment->confirmed_by ?? $payment->recorded_by,
            'snapshot' => $this->snapshot($payment, $user),
        ]);

        AuditLog::record('customer.receipt_generated', 'customer_receipt', $receipt->id, [
            'reference' => $receipt->reference,
            'amount' => $receipt->amount,
        ]);

        return $receipt;
    }

    public function document(CustomerReceipt $receipt): array
    {
        $receipt->loadMissing(['customer', 'invoice']);

        return [
            'reference' => $receipt->reference,
            'receipt_date' => $receipt->receipt_date?->toDateString(),
            'amount' => (float) $receipt->amount,
            'method' => $receipt->method,
            'currency' => $receipt->currency,
            'customer' => [
                'name' => $receipt->customer?->name,
                'account_code' => $receipt->customer?->account_code,
                'address' => $receipt->customer?->address,
            ],
            'invoice_reference' => $receipt->invoice?->reference,
            'snapshot' => $receipt->snapshot ?? [],
        ];
    }

    private function snapshot(CustomerPayment $payment, ?User $user): array
    {
        $business = TenantContext::businessId() !== null
            ? \App\Models\Business::query()->find(TenantContext::businessId())
            : null;

        return [
            'business' => [
                'name' => $business?->name,
                'address' => $business?->address,
                'email' => $business?->email,
                'phone' => $business?->phone,
            ],
            'customer' => [
                'name' => $payment->customer?->name,
                'account_code' => $payment->customer?->account_code,
                'address' => $payment->customer?->address,
            ],
            'payment' => [
                'reference' => $payment->reference,
                'amount' => (float) $payment->amount,
                'method' => $payment->method,
                'notes' => $payment->notes,
                'confirmed_at' => $payment->confirmed_at?->toIso8601String(),
            ],
            'invoice' => $payment->invoice ? [
                'reference' => $payment->invoice->reference,
                'total' => (float) $payment->invoice->total,
                'balance_due' => (float) $payment->invoice->balance_due,
            ] : null,
            'cashier' => $user?->name,
        ];
    }
}
