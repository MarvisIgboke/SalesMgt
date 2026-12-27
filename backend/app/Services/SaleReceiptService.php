<?php

namespace App\Services;

use App\Models\Payment;
use App\Models\Sale;
use App\Models\SaleReceipt;
use App\Models\User;
use App\Support\ReceiptSettings;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;

/** Issues exactly one receipt per confirmed POS payment; the sale is only a nullable reference. */
class SaleReceiptService
{
    public function forPayment(Payment $payment, ?User $user = null, ?Sale $sale = null): SaleReceipt
    {
        $existing = SaleReceipt::query()->where('payment_id', $payment->id)->first();
        if ($existing !== null) {
            return $existing->loadMissing('payment', 'sale');
        }

        $sale ??= $payment->sale()->with(['items', 'customer', 'branch.business', 'user', 'payments'])->firstOrFail();
        $reference = ReferenceGenerator::make('RCP');

        $receipt = SaleReceipt::create([
            'business_id' => $payment->business_id ?? TenantContext::businessId(),
            'branch_id' => $payment->branch_id ?? $sale->branch_id,
            'payment_id' => $payment->id,
            'sale_id' => $payment->sale_id,
            'customer_id' => $payment->customer_id,
            'reference' => $reference,
            'receipt_date' => ($payment->confirmed_at ?? now())->toDateString(),
            'amount' => (float) $payment->amount,
            'method' => $payment->method,
            'currency' => $payment->currency ?? $sale->currency ?? 'NGN',
            'status' => 'issued',
            'issued_by' => $user?->id ?? $payment->confirmed_by ?? $payment->created_by,
            'issued_at' => $payment->confirmed_at ?? now(),
            'snapshot' => $this->buildSnapshot($sale, $payment, $user, $reference),
        ]);

        return $receipt->loadMissing('payment', 'sale');
    }

    public function latestForSale(Sale $sale): ?SaleReceipt
    {
        return SaleReceipt::query()
            ->where('sale_id', $sale->id)
            ->where('status', 'issued')
            ->with('payment', 'sale')
            ->orderByDesc('id')
            ->first();
    }

    /** Compatibility view: latest issued receipt for a sale, or an unsaved preview of pending payments. */
    public function previewForSale(Sale $sale): array
    {
        $latest = $this->latestForSale($sale);
        if ($latest !== null) {
            return $latest->snapshot ?? [];
        }

        $sale->loadMissing(['items', 'customer', 'branch.business', 'user', 'payments']);

        return $this->buildSnapshot($sale, null, $sale->user);
    }

    /** @return array<string, mixed> */
    public function buildSnapshot(Sale $sale, ?Payment $payment = null, ?User $user = null, ?string $receiptReference = null): array
    {
        $sale->loadMissing(['items', 'customer', 'branch.business', 'user', 'payments']);

        $items = $sale->items->map(fn ($item) => [
            'id' => (int) $item->id,
            'product_id' => $item->product_id === null ? null : (int) $item->product_id,
            'variant_id' => $item->variant_id === null ? null : (int) $item->variant_id,
            'product_name' => $item->name,
            'variant_name' => $item->variant_name,
            'sku' => $item->sku ?? '',
            'quantity' => (float) $item->quantity,
            'unit_price' => (float) $item->unit_price,
            'discount' => (float) $item->discount,
            'tax' => (float) $item->tax,
            'line_total' => (float) $item->line_total,
            'stock_qty' => 0,
            'stock_warning' => null,
            'expiry_warning' => null,
            'requires_approval' => false,
            'approval_reasons' => [],
        ])->values()->all();

        $payments = $payment !== null ? collect([$payment]) : $sale->payments;
        $paymentMethods = $payments->map(fn (Payment $row) => [
            'method' => $row->method,
            'amount' => (float) $row->amount,
            'reference' => $row->reference,
            'status' => $row->status,
        ])->values()->all();

        if ($paymentMethods === []) {
            $paymentMethods[] = ['method' => $sale->payment_status === 'credit' ? 'credit' : 'cash', 'amount' => (float) $sale->total];
        }

        $business = $sale->branch?->business;
        $config = ReceiptSettings::resolve($sale->branch_id);

        if ($business !== null) {
            $config = ReceiptSettings::effective($config, $business, $sale->branch);
            $config['currency'] = $business->currency;
        }

        return [
            'business_name' => $business?->name ?? 'Business',
            'branch_name' => $sale->branch?->name ?? 'Branch',
            'receipt_number' => $receiptReference ?? ($payment !== null
                ? (SaleReceipt::query()->where('payment_id', $payment->id)->value('reference') ?? ReferenceGenerator::make('RCP'))
                : 'PENDING-'.str_pad((string) $sale->id, 6, '0', STR_PAD_LEFT)),
            'sale_reference' => $sale->reference,
            'payment_reference' => $payment?->reference,
            'customer_name' => $sale->customer?->name,
            'staff_name' => $user?->name ?? $sale->user?->name ?? 'Staff',
            'items' => $items,
            'subtotal' => (float) $sale->subtotal,
            'discount_total' => (float) $sale->discount_total,
            'tax_total' => (float) $sale->tax_total,
            'total' => (float) $sale->total,
            'amount_paid' => $payment !== null ? (float) $payment->amount : (float) $sale->paid_amount,
            'change_due' => $payment !== null ? (float) $payment->change_due : (float) $sale->change_due,
            'payment_status' => $sale->payment_status,
            'payment_methods' => $paymentMethods,
            'created_at' => $sale->created_at?->toIso8601String(),
            'config' => $config,
            'qr_verification' => [
                'payload' => implode('|', [$sale->reference, number_format((float) $sale->total, 2, '.', ''), substr(sha1($sale->reference.'|'.$sale->id), 0, 12)]),
            ],
        ];
    }
}
