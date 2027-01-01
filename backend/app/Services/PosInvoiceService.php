<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\FinanceApproval;
use App\Models\PosCart;
use App\Models\PosInvoice;
use App\Models\PosInvoiceItem;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;

class PosInvoiceService
{
    public const PAYMENT_METHODS = ['cash', 'bank_transfer', 'card', 'online', 'credit'];

    public function __construct(
        private readonly FinanceApprovalService $finance,
        private readonly PosService $pos,
        private readonly ShiftService $shifts,
        private readonly SaleSessionService $saleSessions,
    ) {
    }

    public function issue(User $user, PosCart $cart, array $data): PosInvoice
    {
        $items = $cart->items ?? [];
        if ($items === []) {
            throw new ApiException('empty_cart', 'Add at least one item before issuing an invoice.', 422);
        }

        $customer = Customer::query()->find((int) ($data['customer_id'] ?? 0));
        if ($customer === null) {
            throw new ApiException('customer_required', 'Select a registered customer to issue an invoice.', 422);
        }

        $invoice = DB::transaction(function () use ($user, $cart, $data, $customer, $items) {
            $branchId = $cart->branch_id === null ? null : (int) $cart->branch_id;
            $shift = $this->shifts->currentForBranch($branchId);
            $session = $branchId === null ? null : $this->saleSessions->currentForUser($user->id, $branchId);

            $invoice = PosInvoice::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'reference' => 'PINV-'.now()->format('ymd').'-'.strtoupper(substr(bin2hex(random_bytes(3)), 0, 6)),
                'customer_id' => (int) $customer->id,
                'shift_id' => $shift?->id,
                'sale_session_id' => $session?->id,
                'issued_by' => $user->id,
                'status' => 'pending_approval',
                'issue_date' => now()->toDateString(),
                'due_date' => $data['due_date'] ?? null,
                'subtotal' => (float) $cart->subtotal,
                'discount_total' => (float) $cart->discount_total,
                'tax_total' => (float) $cart->tax_total,
                'total' => (float) $cart->total,
                'currency' => $cart->currency ?? 'NGN',
                'notes' => $data['notes'] ?? null,
            ]);

            foreach ($items as $line) {
                $factor = (float) ($line['conversion_factor'] ?? 1);
                $baseQty = (float) ($line['base_quantity'] ?? $line['quantity']);
                PosInvoiceItem::create([
                    'pos_invoice_id' => $invoice->id,
                    'product_id' => $line['product_id'] ?? null,
                    'variant_id' => $line['variant_id'] ?? null,
                    'product_unit_id' => $line['product_unit_id'] ?? null,
                    'product_name' => (string) ($line['product_name'] ?? 'Item'),
                    'variant_name' => $line['variant_name'] ?? null,
                    'sku' => $line['sku'] ?? null,
                    'unit_name' => $line['unit_name'] ?? null,
                    'quantity' => (float) $line['quantity'],
                    'base_quantity' => $baseQty,
                    'conversion_factor' => $factor,
                    'base_unit_price' => (float) ($line['base_unit_price'] ?? ($factor > 0 ? (float) $line['unit_price'] / $factor : (float) $line['unit_price'])),
                    'unit_price' => (float) $line['unit_price'],
                    'discount' => (float) ($line['discount'] ?? 0),
                    'tax' => (float) ($line['tax'] ?? 0),
                    'line_total' => (float) ($line['line_total'] ?? 0),
                ]);
            }

            $this->finance->request(
                $user,
                'pos_invoice',
                (int) $invoice->id,
                FinanceApprovalService::POS_INVOICE,
                ['total' => (float) $invoice->total, 'items' => count($items), 'reference' => $invoice->reference],
                [],
                'POS invoice issued for finance confirmation of payment.',
            );

            // Cart is consumed by the invoice; stock, sale and payment are untouched
            // until finance approves.
            $cart->forceFill([
                'items' => [],
                'subtotal' => 0,
                'discount_total' => 0,
                'tax_total' => 0,
                'total' => 0,
                'state' => 'converted',
            ])->save();

            return $invoice;
        });

        AuditLog::record('pos_invoice.issued', 'pos_invoice', $invoice->id, [
            'reference' => $invoice->reference,
            'total' => (float) $invoice->total,
            'customer_id' => (int) $invoice->customer_id,
        ]);

        return $invoice->load(['items', 'customer', 'branch', 'issuer']);
    }

    public function document(PosInvoice $invoice): array
    {
        $invoice->loadMissing(['items', 'customer', 'branch', 'issuer', 'approver', 'sale']);
        $business = \App\Models\Business::query()->find(TenantContext::businessId());

        return [
            'reference' => $invoice->reference,
            'status' => $invoice->status,
            'issue_date' => $invoice->issue_date?->toDateString(),
            'due_date' => $invoice->due_date?->toDateString(),
            'approved_at' => $invoice->approved_at?->toIso8601String(),
            'payment_method' => $invoice->payment_method,
            'sale_reference' => $invoice->sale?->reference,
            'business' => [
                'name' => $business?->name,
                'address' => $business?->address,
                'email' => $business?->email,
                'phone' => $business?->phone,
            ],
            'branch' => $invoice->branch?->name,
            'customer' => [
                'name' => $invoice->customer?->name,
                'email' => $invoice->customer?->email,
                'phone' => $invoice->customer?->phone,
                'address' => $invoice->customer?->address,
            ],
            'issued_by' => $invoice->issuer?->name,
            'approved_by' => $invoice->approver?->name,
            'items' => $invoice->items->map(fn (PosInvoiceItem $i) => $i->present())->values()->all(),
            'subtotal' => (float) $invoice->subtotal,
            'discount_total' => (float) $invoice->discount_total,
            'tax_total' => (float) $invoice->tax_total,
            'total' => (float) $invoice->total,
            'currency' => $invoice->currency ?? 'NGN',
            'notes' => $invoice->notes,
            'rejection_reason' => $invoice->rejection_reason,
        ];
    }

    public function approve(PosInvoice $invoice, User $approver, string $paymentMethod, ?string $notes = null): PosInvoice
    {
        if ($invoice->status !== 'pending_approval') {
            throw new ApiException('INVOICE_NOT_PENDING', 'Only invoices pending finance approval can be approved.', 422);
        }

        if (! in_array($paymentMethod, self::PAYMENT_METHODS, true)) {
            throw new ApiException('validation_error', 'Select a valid payment method.', 422);
        }

        $invoice->load(['items', 'customer']);
        $issuer = $invoice->issuer;

        $cartItems = $invoice->items->map(fn (PosInvoiceItem $i) => [
            'product_id' => $i->product_id,
            'variant_id' => $i->variant_id,
            'product_unit_id' => $i->product_unit_id,
            'product_name' => $i->product_name,
            'variant_name' => $i->variant_name,
            'sku' => $i->sku,
            'unit_name' => $i->unit_name,
            'quantity' => (float) $i->quantity,
            'base_quantity' => (float) $i->base_quantity,
            'conversion_factor' => (float) $i->conversion_factor,
            'base_unit_price' => (float) $i->base_unit_price,
            'unit_price' => (float) $i->unit_price,
            'discount' => (float) $i->discount,
            'tax' => (float) $i->tax,
            'line_total' => (float) $i->line_total,
        ])->values()->all();

        $cart = new PosCart([
            'business_id' => $invoice->business_id,
            'branch_id' => $invoice->branch_id,
            'user_id' => $invoice->issued_by,
            'reference' => 'INV-'.$invoice->reference,
            'customer_id' => $invoice->customer_id,
            'items' => $cartItems,
            'currency' => $invoice->currency,
            'state' => 'converted',
            'subtotal' => (float) $invoice->subtotal,
            'discount_total' => (float) $invoice->discount_total,
            'tax_total' => (float) $invoice->tax_total,
            'total' => (float) $invoice->total,
        ]);
        $cart->save();

        $context = [];
        if ($invoice->shift_id !== null) {
            $context['shift'] = Shift::query()->find($invoice->shift_id);
        }
        if ($invoice->sale_session_id !== null) {
            $context['session'] = SaleSession::query()->find($invoice->sale_session_id);
        }

        $result = $this->pos->charge(
            $cart,
            ['method' => $paymentMethod, 'notes' => $notes ?: 'POS invoice '.$invoice->reference],
            $issuer ?? $approver,
            null,
            true,
            $context,
        );

        $sale = $result['sale'];
        $payment = $sale?->payments()->where('status', 'confirmed')->latest('id')->first();

        $invoice->forceFill([
            'status' => 'approved',
            'payment_method' => $paymentMethod,
            'payment_reference' => $payment?->reference,
            'approved_by' => $approver->id,
            'approved_at' => now(),
            'sale_id' => $sale?->id,
            'payment_id' => $payment?->id,
        ])->save();

        AuditLog::record('pos_invoice.approved', 'pos_invoice', $invoice->id, [
            'reference' => $invoice->reference,
            'sale_id' => $sale?->id,
            'payment_method' => $paymentMethod,
            'approved_by' => $approver->id,
        ]);

        return $invoice->fresh(['items', 'customer', 'branch', 'sale']);
    }

    public function reject(PosInvoice $invoice, User $approver, ?string $reason): PosInvoice
    {
        if ($invoice->status !== 'pending_approval') {
            throw new ApiException('INVOICE_NOT_PENDING', 'Only invoices pending finance approval can be rejected.', 422);
        }

        $invoice->forceFill([
            'status' => 'rejected',
            'rejection_reason' => $reason,
            'approved_by' => $approver->id,
            'approved_at' => now(),
        ])->save();

        AuditLog::record('pos_invoice.rejected', 'pos_invoice', $invoice->id, [
            'reference' => $invoice->reference,
            'reason' => $reason,
        ]);

        return $invoice->fresh(['items', 'customer']);
    }
}
