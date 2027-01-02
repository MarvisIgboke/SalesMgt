<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\GoodsReceipt;
use App\Models\GoodsReceiptItem;
use App\Models\Notification;
use App\Models\PurchaseItem;
use App\Models\PurchaseOrder;
use App\Models\Supplier;
use App\Models\SupplierAccount;
use App\Models\SupplierCreditNote;
use App\Models\SupplierInvoice;
use App\Models\SupplierInvoiceItem;
use App\Models\SupplierLedgerEntry;
use App\Models\SupplierPayment;
use App\Models\SupplierPaymentAllocation;
use App\Models\SupplierReceipt;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class SupplierPayableService
{
    public function account(Supplier $supplier): SupplierAccount
    {
        return SupplierAccount::query()->firstOrCreate(
            ['supplier_id' => $supplier->id],
            ['business_id' => TenantContext::businessId(), 'balance' => 0, 'credit_balance' => 0],
        );
    }

    // ---------------------------------------------------------------- invoices

    /** Items actually received from a supplier, available to place on an invoice. */
    public function purchaseItemsForInvoice(int $supplierId, ?int $purchaseOrderId = null): array
    {
        $invoiced = SupplierInvoiceItem::query()
            ->whereNotNull('source_type')
            ->whereIn('source_type', ['goods_receipt_item', 'purchase_item'])
            ->get(['source_type', 'source_id'])
            ->map(fn (SupplierInvoiceItem $row) => $row->source_type.':'.$row->source_id)
            ->all();

        $receiptIds = GoodsReceipt::query()
            ->where('supplier_id', $supplierId)
            ->when($purchaseOrderId !== null, fn ($q) => $q->where('purchase_order_id', $purchaseOrderId))
            ->pluck('id')->all();

        $items = GoodsReceiptItem::query()
            ->with('product')
            ->whereIn('goods_receipt_id', $receiptIds)
            ->orderBy('id')
            ->get()
            ->map(fn (GoodsReceiptItem $item) => [
                'source_type' => 'goods_receipt_item',
                'source_id' => (int) $item->id,
                'product_id' => $item->product_id === null ? null : (int) $item->product_id,
                'product_name' => $item->product?->name,
                'sku' => $item->product?->sku,
                'description' => $item->product?->name ?? 'Received item',
                'quantity' => (float) $item->quantity,
                'unit_price' => (float) $item->cost_price,
                'invoiced' => in_array('goods_receipt_item:'.$item->id, $invoiced, true),
            ])->all();

        if ($items !== [] || $purchaseOrderId !== null) {
            $orderIds = PurchaseOrder::query()
                ->where('supplier_id', $supplierId)
                ->when($purchaseOrderId !== null, fn ($q) => $q->where('id', $purchaseOrderId))
                ->pluck('id')->all();
            $orderItems = PurchaseItem::query()
                ->with('product')
                ->whereIn('purchase_order_id', $orderIds)
                ->orderBy('id')
                ->get()
                ->map(fn (PurchaseItem $item) => [
                    'source_type' => 'purchase_item',
                    'source_id' => (int) $item->id,
                    'product_id' => $item->product_id === null ? null : (int) $item->product_id,
                    'product_name' => $item->product?->name,
                    'sku' => $item->product?->sku,
                    'description' => $item->product?->name ?? 'Ordered item',
                    'quantity' => (float) $item->quantity,
                    'unit_price' => (float) $item->unit_cost,
                    'invoiced' => in_array('purchase_item:'.$item->id, $invoiced, true),
                ])->all();

            $seen = [];
            foreach ($items as $item) {
                $seen[$item['source_type'].':'.$item['source_id']] = true;
            }
            foreach ($orderItems as $item) {
                $key = $item['source_type'].':'.$item['source_id'];
                if (! isset($seen[$key])) {
                    $items[] = $item;
                }
            }
        }

        return $items;
    }

    /** One PO -> exactly one approved invoice, with its charge posted to the ledger. */
    public function createInvoice(User $user, array $data): SupplierInvoice
    {
        if (empty($data['purchase_order_id'])) {
            throw new ApiException('PURCHASE_ORDER_REQUIRED', 'Select a purchase order; every invoice is generated from one PO.', 422);
        }
        $poId = (int) $data['purchase_order_id'];
        $supplier = Supplier::query()->findOrFail((int) $data['supplier_id']);
        $order = PurchaseOrder::query()->with('items.product')->findOrFail($poId);

        if ($order->supplier_id !== null && (int) $order->supplier_id !== (int) $supplier->id) {
            throw new ApiException('PO_SUPPLIER_MISMATCH', 'The selected supplier does not own this purchase order.', 422);
        }
        if (in_array($order->status, ['draft', 'cancelled'], true)) {
            throw new ApiException('INVALID_PO_STATUS', 'Cannot invoice a draft or cancelled purchase order.', 422);
        }
        $poItems = $order->items->values();
        if ($poItems->isEmpty()) {
            throw new ApiException('NO_ITEMS', 'This purchase order has no items to invoice.', 422);
        }

        $lines = $poItems->map(fn (PurchaseItem $item) => [
            'source_type' => 'purchase_item',
            'source_id' => (int) $item->id,
            'product_id' => $item->product_id === null ? null : (int) $item->product_id,
            'sku' => $item->product?->sku,
            'description' => $item->product?->name ?? 'Ordered item',
            'quantity' => (float) $item->quantity,
            'unit_price' => (float) $item->unit_cost,
            'tax_rate' => 0,
            'discount' => 0,
        ])->all();

        return DB::transaction(function () use ($user, $supplier, $order, $data, $lines, $poId) {
            PurchaseOrder::query()->whereKey($poId)->lockForUpdate()->firstOrFail();
            if (SupplierInvoice::query()->where('purchase_order_id', $poId)->exists()) {
                throw new ApiException('INVOICE_ALREADY_EXISTS', 'This purchase order already has an invoice.', 422);
            }
            if ($order->supplier_id === null) {
                $order->forceFill(['supplier_id' => $supplier->id])->save();
            }

            $total = round(array_sum(array_map(
                fn (array $line) => round((float) $line['quantity'] * (float) $line['unit_price'], 2),
                $lines,
            )), 2);

            $invoice = SupplierInvoice::create([
                'business_id' => TenantContext::businessId(),
                'supplier_id' => $supplier->id,
                'purchase_order_id' => (int) $order->id,
                'invoice_number' => $data['invoice_number'] ?? null,
                'reference' => ReferenceGenerator::make('SINV'),
                'source' => 'purchase_order',
                'source_reference' => $order->reference,
                'issue_date' => $data['issue_date'] ?? now()->toDateString(),
                'due_date' => $data['due_date'] ?? null,
                'currency' => $data['currency'] ?? null,
                'subtotal' => $total,
                'discount_total' => 0,
                'tax_total' => 0,
                'amount' => $total,
                'amount_allocated' => 0,
                'balance_due' => $total,
                'status' => 'approved',
                'approved_by' => $user->id,
                'approved_at' => now(),
                'notes' => $data['notes'] ?? null,
                'attachment_path' => $data['attachment_path'] ?? null,
            ]);

            foreach ($lines as $index => $line) {
                SupplierInvoiceItem::create([
                    'business_id' => TenantContext::businessId(),
                    'supplier_invoice_id' => $invoice->id,
                    'line_no' => $index + 1,
                    'product_id' => $line['product_id'],
                    'source_type' => $line['source_type'],
                    'source_id' => $line['source_id'],
                    'description' => $line['description'],
                    'sku' => $line['sku'],
                    'quantity' => $line['quantity'],
                    'unit_price' => $line['unit_price'],
                    'tax_rate' => 0,
                    'discount' => 0,
                    'line_total' => round($line['quantity'] * $line['unit_price'], 2),
                ]);
            }

            $account = SupplierAccount::query()->where('supplier_id', $supplier->id)->lockForUpdate()->first();
            if ($account === null) {
                $account = SupplierAccount::create([
                    'business_id' => TenantContext::businessId(), 'supplier_id' => $supplier->id,
                    'balance' => 0, 'credit_balance' => 0,
                ]);
            }
            $entry = $this->postEntry(
                $account, 'invoice_charge', $total, 0,
                (string) ($invoice->issue_date?->toDateString() ?? now()->toDateString()), $invoice->reference,
                'PO '.$order->reference.' · Invoice '.$invoice->reference,
                ['supplier_invoice_id' => $invoice->id, 'purchase_order_id' => (int) $order->id],
                $user,
            );
            $account->forceFill(['balance' => (float) $entry->balance_after, 'last_ledger_id' => $entry->id])->save();

            AuditLog::record('supplier_invoice.created', 'supplier_invoice', $invoice->id, [
                'reference' => $invoice->reference, 'po' => $order->reference, 'total' => $total,
            ]);

            return $invoice->load('items');
        });
    }

    public function submitInvoice(User $user, SupplierInvoice $invoice): SupplierInvoice
    {
        if ($invoice->status !== 'draft') {
            throw new ApiException('INVOICE_NOT_DRAFT', 'Only draft invoices can be submitted.', 422);
        }

        $invoice->forceFill(['status' => 'submitted', 'submitted_by' => $user->id])->save();
        AuditLog::record('supplier_invoice.submitted', 'supplier_invoice', $invoice->id, []);
        $this->notifyRole('purchases.approve', 'supplier.invoice_submitted', 'Supplier invoice submitted',
            sprintf('%s submitted supplier invoice %s.', $user->name, $invoice->reference),
            ['supplier_invoice_id' => $invoice->id], $user->id);

        return $invoice->fresh();
    }

    public function approveInvoice(User $user, SupplierInvoice $invoice): SupplierInvoice
    {
        if (! in_array($invoice->status, ['draft', 'submitted'], true)) {
            throw new ApiException('INVOICE_NOT_APPROVABLE', 'This invoice cannot be approved.', 422);
        }

        return DB::transaction(function () use ($user, $invoice) {
            $invoice = SupplierInvoice::query()->whereKey($invoice->id)->lockForUpdate()->firstOrFail();
            if (! in_array($invoice->status, ['draft', 'submitted'], true)) {
                throw new ApiException('INVOICE_NOT_APPROVABLE', 'This invoice cannot be approved.', 422);
            }
            $account = SupplierAccount::query()->where('supplier_id', $invoice->supplier_id)->lockForUpdate()->first();
            if ($account === null) {
                $account = SupplierAccount::create([
                    'business_id' => $invoice->business_id, 'supplier_id' => $invoice->supplier_id,
                    'balance' => 0, 'credit_balance' => 0,
                ]);
            }

            $alreadyPosted = SupplierLedgerEntry::query()
                ->where('supplier_invoice_id', $invoice->id)
                ->where('type', 'invoice_charge')
                ->exists();

            if (! $alreadyPosted) {
                $entry = $this->postEntry($account, 'invoice_charge', (float) $invoice->amount, 0,
                    (string) ($invoice->issue_date?->toDateString() ?? now()->toDateString()),
                    $invoice->reference, 'Supplier invoice '.$invoice->reference,
                    ['supplier_invoice_id' => $invoice->id], $user);
                $account->last_ledger_id = $entry->id;
                $account->save();
            }

            $invoice->forceFill([
                'status' => 'approved',
                'approved_by' => $user->id,
                'approved_at' => now(),
                'balance_due' => round(max(0, (float) $invoice->amount - (float) $invoice->amount_allocated), 2),
            ])->save();

            AuditLog::record('supplier_invoice.approved', 'supplier_invoice', $invoice->id, [
                'reference' => $invoice->reference, 'amount' => $invoice->amount,
            ]);

            return $invoice->fresh();
        });
    }

    public function rejectInvoice(User $user, SupplierInvoice $invoice, string $reason): SupplierInvoice
    {
        return DB::transaction(function () use ($user, $invoice, $reason) {
            $locked = SupplierInvoice::query()->whereKey($invoice->id)->lockForUpdate()->firstOrFail();
            if (! in_array($locked->status, ['draft', 'submitted'], true)) {
                throw new ApiException('INVOICE_NOT_REJECTABLE', 'This invoice has already been approved and cannot be rejected.', 422);
            }
            $locked->forceFill(['status' => 'draft', 'notes' => trim(($locked->notes ?? '').' [Rejected: '.$reason.']')])->save();
            AuditLog::record('supplier_invoice.rejected', 'supplier_invoice', $locked->id, ['reason' => $reason]);

            return $locked->fresh();
        });
    }

    // ---------------------------------------------------------------- payments

    public function recordPayment(User $user, array $data): SupplierPayment
    {
        if (! empty($data['allocations'])) {
            throw new ApiException('ALLOCATIONS_DISABLED', 'Payments are not attached to invoices; they reduce the supplier balance directly.', 422);
        }
        $supplier = Supplier::query()->findOrFail((int) $data['supplier_id']);
        $amount = round((float) $data['amount'], 2);
        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'Payment amount must be greater than zero.', 422);
        }

        $mode = \App\Models\BusinessSetting::value('supplier_payment_confirmation_mode', null) === 'finance' ? 'pending_approval' : 'confirmed';

        return DB::transaction(function () use ($user, $supplier, $data, $amount, $mode) {
            // Payments are never attached to individual invoices; they credit the supplier balance sheet.
            $payment = SupplierPayment::create([
                'business_id' => TenantContext::businessId(),
                'supplier_id' => $supplier->id,
                'reference' => ReferenceGenerator::make('SPAY'),
                'payment_date' => $data['payment_date'] ?? now()->toDateString(),
                'amount' => $amount,
                'currency' => $data['currency'] ?? null,
                'method' => $data['method'] ?? 'cash',
                'bank_reference' => $data['bank_reference'] ?? null,
                'unapplied_amount' => 0,
                'status' => $mode,
                'notes' => $data['notes'] ?? null,
                'attachment_path' => $data['attachment_path'] ?? null,
                'recorded_by' => $user->id,
                'approved_by' => $mode === 'confirmed' ? $user->id : null,
                'approved_at' => $mode === 'confirmed' ? now() : null,
            ]);

            AuditLog::record('supplier_payment.recorded', 'supplier_payment', $payment->id, [
                'reference' => $payment->reference, 'amount' => $amount, 'status' => $payment->status,
            ]);

            if ($mode === 'confirmed') {
                $this->postPayment($payment, $user);
            } else {
                $this->notifyRole('purchases.approve', 'supplier.payment_pending', 'Supplier payment pending',
                    sprintf('A payment of %s to %s awaits confirmation.', $amount, $supplier->name),
                    ['supplier_payment_id' => $payment->id], $user->id);
            }

            return $payment->load('allocations');
        });
    }

    public function allocate(User $user, SupplierPayment $payment, array $allocations): SupplierPayment
    {
        throw new ApiException('ALLOCATIONS_DISABLED', 'Payments are not attached to invoices; they reduce the supplier balance directly.', 422);
    }

    private function legacyAllocate(User $user, SupplierPayment $payment, array $allocations): SupplierPayment
    {
        if ($payment->status !== 'pending_approval') {
            throw new ApiException('PAYMENT_NOT_PENDING', 'Only a pending payment can be allocated before confirmation.', 422);
        }

        return DB::transaction(function () use ($user, $payment, $allocations) {
            return $this->applyAllocations($payment, $allocations, $user);
        });
    }

    private function applyAllocations(SupplierPayment $payment, array $allocations, User $user): SupplierPayment
    {
        $seen = [];
            $total = 0.0;
            foreach ($allocations as $allocation) {
                $invoiceId = (int) ($allocation['supplier_invoice_id'] ?? 0);
                $amount = round((float) ($allocation['amount'] ?? 0), 2);
                if ($amount <= 0) {
                    throw new ApiException('INVALID_ALLOCATION', 'Allocation amounts must be greater than zero.', 422);
                }
                if (isset($seen[$invoiceId])) {
                    throw new ApiException('DUPLICATE_ALLOCATION', 'An invoice can only appear once per payment.', 422);
                }
                $seen[$invoiceId] = true;

                $invoice = SupplierInvoice::query()->findOrFail($invoiceId);
                abort_unless((int) $invoice->supplier_id === (int) $payment->supplier_id, 422, 'Invoice belongs to a different supplier.');
                if ($amount > (float) $invoice->balance_due + 0.001) {
                    throw new ApiException('OVER_ALLOCATION', 'Allocation exceeds the invoice balance.', 422);
                }

                SupplierPaymentAllocation::query()->updateOrCreate(
                    ['supplier_payment_id' => $payment->id, 'supplier_invoice_id' => $invoiceId],
                    ['business_id' => $payment->business_id, 'amount' => $amount, 'allocated_by' => $user->id, 'allocated_at' => now()],
                );
                $total += $amount;
            }

            if ($total > (float) $payment->amount + 0.001) {
                throw new ApiException('OVER_ALLOCATION', 'Total allocations exceed the payment amount.', 422);
            }

            $payment->forceFill([
                'unapplied_amount' => round((float) $payment->amount - $total, 2),
                'invoice_id' => array_key_first($seen) ?: null,
            ])->save();

        return $payment->fresh('allocations');
    }

    public function confirmPayment(User $user, SupplierPayment $payment): array
    {
        if ($payment->status !== 'pending_approval') {
            throw new ApiException('PAYMENT_NOT_PENDING', 'Only a pending payment can be confirmed.', 422);
        }

        return DB::transaction(function () use ($user, $payment) {
            $payment = SupplierPayment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();
            if ($payment->status !== 'pending_approval') {
                throw new ApiException('PAYMENT_NOT_PENDING', 'This payment was already decided.', 422);
            }

            $payment->forceFill([
                'status' => 'confirmed', 'approved_by' => $user->id, 'approved_at' => now(),
            ])->save();

            [$ledger, $receipt] = $this->postPayment($payment, $user);

            AuditLog::record('supplier_payment.confirmed', 'supplier_payment', $payment->id, [
                'reference' => $payment->reference, 'receipt' => $receipt->reference,
            ]);

            return [$payment->fresh(), $ledger, $receipt];
        });
    }

    public function rejectPayment(User $user, SupplierPayment $payment, string $reason): SupplierPayment
    {
        return DB::transaction(function () use ($user, $payment, $reason) {
            $locked = SupplierPayment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();
            if ($locked->status !== 'pending_approval') {
                throw new ApiException('PAYMENT_NOT_PENDING', 'Only a pending payment can be rejected.', 422);
            }
            $locked->forceFill([
                'status' => 'rejected',
                'notes' => trim(($locked->notes ?? '').' [Rejected: '.$reason.']'),
                'approved_by' => $user->id,
                'approved_at' => now(),
            ])->save();
            SupplierPaymentAllocation::query()->where('supplier_payment_id', $locked->id)->delete();
            AuditLog::record('supplier_payment.rejected', 'supplier_payment', $locked->id, ['reason' => $reason]);

            return $locked->fresh();
        });
    }

    /** @return array{0: SupplierLedgerEntry, 1: SupplierReceipt} */
    private function postPayment(SupplierPayment $payment, User $user): array
    {
        $supplier = Supplier::query()->findOrFail($payment->supplier_id);
        $account = SupplierAccount::query()->where('supplier_id', $supplier->id)->lockForUpdate()->first();
        if ($account === null) {
            $account = SupplierAccount::create([
                'business_id' => $payment->business_id, 'supplier_id' => $supplier->id,
                'balance' => 0, 'credit_balance' => 0,
            ]);
        }

        // No invoice allocations: the payment credits the supplier balance sheet as a whole.
        $receipt = SupplierReceipt::query()->firstOrCreate(
            ['supplier_payment_id' => $payment->id],
            [
                'business_id' => $payment->business_id,
                'branch_id' => TenantContext::branchId(),
                'supplier_id' => $payment->supplier_id,
                'reference' => ReferenceGenerator::make('SRCP'),
                'receipt_date' => $payment->payment_date ?? now()->toDateString(),
                'amount' => (float) $payment->amount,
                'currency' => $payment->currency,
                'method' => $payment->method,
                'issued_by' => $user->id,
                'snapshot' => $this->receiptSnapshot($payment),
            ],
        );
        $payment->forceFill(['receipt_id' => $receipt->id])->save();

        $ledger = $this->postEntry($account, 'payment', 0, (float) $payment->amount,
            $payment->payment_date?->toDateString() ?? now()->toDateString(),
            $receipt->reference, 'Payment '.$payment->reference.' · Receipt '.$receipt->reference,
            ['supplier_payment_id' => $payment->id, 'supplier_receipt_id' => $receipt->id], $user);

        $account->balance = (float) $ledger->balance_after;
        $account->last_ledger_id = $ledger->id;
        $account->save();

        $this->notifyRole('purchases.approve', 'supplier.payment_confirmed', 'Supplier payment confirmed',
            sprintf('Payment %s to %s was confirmed.', $payment->reference, $supplier->name),
            ['supplier_payment_id' => $payment->id], $user->id);

        return [$ledger, $receipt];
    }

    // ------------------------------------------------------------ credit notes

    public function createCreditNote(User $user, array $data): SupplierCreditNote
    {
        $supplier = Supplier::query()->findOrFail((int) $data['supplier_id']);
        $amount = round((float) $data['amount'], 2);
        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'Credit note amount must be greater than zero.', 422);
        }
        if (isset($data['supplier_invoice_id'])) {
            $invoice = SupplierInvoice::query()->findOrFail((int) $data['supplier_invoice_id']);
            if ((int) $invoice->supplier_id !== (int) $supplier->id) {
                throw new ApiException('INVOICE_SUPPLIER_MISMATCH', 'The selected invoice belongs to a different supplier.', 422);
            }
        }

        $note = SupplierCreditNote::create([
            'business_id' => TenantContext::businessId(),
            'supplier_id' => $supplier->id,
            'supplier_invoice_id' => isset($data['supplier_invoice_id']) ? (int) $data['supplier_invoice_id'] : null,
            'reference' => ReferenceGenerator::make('SCN'),
            'issue_date' => $data['issue_date'] ?? now()->toDateString(),
            'amount' => $amount,
            'reason' => $data['reason'] ?? null,
            'status' => 'draft',
        ]);

        AuditLog::record('supplier_credit_note.created', 'supplier_credit_note', $note->id, []);

        return $note;
    }

    public function approveCreditNote(User $user, SupplierCreditNote $note): SupplierCreditNote
    {
        if ($note->status !== 'draft') {
            throw new ApiException('CREDIT_NOTE_NOT_APPROVABLE', 'Only draft credit notes can be approved.', 422);
        }

        return DB::transaction(function () use ($user, $note) {
            $note = SupplierCreditNote::query()->whereKey($note->id)->lockForUpdate()->firstOrFail();
            if ($note->status !== 'draft') {
                throw new ApiException('CREDIT_NOTE_NOT_APPROVABLE', 'Only draft credit notes can be approved.', 422);
            }
            $account = SupplierAccount::query()->where('supplier_id', $note->supplier_id)->lockForUpdate()->first();
            if ($account === null) {
                $account = SupplierAccount::create([
                    'business_id' => $note->business_id, 'supplier_id' => $note->supplier_id,
                    'balance' => 0, 'credit_balance' => 0,
                ]);
            }

            if ($note->supplier_invoice_id !== null) {
                $invoice = SupplierInvoice::query()->whereKey($note->supplier_invoice_id)->lockForUpdate()->firstOrFail();
                if ((int) $invoice->supplier_id !== (int) $note->supplier_id) {
                    throw new ApiException('INVOICE_SUPPLIER_MISMATCH', 'The selected invoice belongs to a different supplier.', 422);
                }
                $applied = round(min((float) $invoice->amount, (float) $invoice->amount_allocated + (float) $note->amount), 2);
                $balance = round(max(0, (float) $invoice->amount - $applied), 2);
                $invoice->forceFill([
                    'amount_allocated' => $applied,
                    'balance_due' => $balance,
                    'status' => $balance <= 0.001 ? 'paid' : 'partially_paid',
                ])->save();
            } else {
                $account->credit_balance = round((float) $account->credit_balance + (float) $note->amount, 2);
            }

            $entry = $this->postEntry($account, 'credit_note', 0, (float) $note->amount,
                $note->issue_date?->toDateString() ?? now()->toDateString(),
                $note->reference, 'Credit note '.$note->reference,
                ['credit_note_id' => $note->id, 'supplier_invoice_id' => $note->supplier_invoice_id], $user);
            $account->balance = (float) $entry->balance_after;
            $account->last_ledger_id = $entry->id;
            $account->save();

            $note->forceFill(['status' => 'approved', 'approved_by' => $user->id, 'approved_at' => now()])->save();
            AuditLog::record('supplier_credit_note.approved', 'supplier_credit_note', $note->id, []);

            return $note->fresh();
        });
    }

    // ------------------------------------------------------------------ ledger

    public function ledger(Supplier $supplier, array $filters, int $perPage = 15): LengthAwarePaginator
    {
        $query = SupplierLedgerEntry::query();
        TenantContext::scopeToBranch($query);

        return $query
            ->where('supplier_id', $supplier->id)
            ->when(! empty($filters['type']), fn ($q) => $q->where('type', $filters['type']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('entry_date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('entry_date', '<=', $filters['to']))
            ->orderBy('entry_date')->orderBy('id')
            ->paginate($perPage);
    }

    /** Balance sheet: PO/Invoice charges vs Payment/Receipt credits and resulting balance due. */
    public function payableSheet(Supplier $supplier, ?string $from = null, ?string $to = null): array
    {
        $base = SupplierLedgerEntry::query()->where('supplier_id', $supplier->id);
        $opening = $from === null
            ? 0.0
            : (float) (clone $base)->where('entry_date', '<', Carbon::parse($from)->startOfDay())
                ->selectRaw('COALESCE(SUM(debit - credit), 0) AS opening')->value('opening');

        $entries = (clone $base)->with(['invoice', 'purchaseOrder', 'payment', 'receipt'])
            ->when($from !== null, fn ($q) => $q->whereDate('entry_date', '>=', $from))
            ->when($to !== null, fn ($q) => $q->whereDate('entry_date', '<=', $to))
            ->orderBy('entry_date')->orderBy('id')->get();

        $poQuery = PurchaseOrder::query()->where('supplier_id', $supplier->id)
            ->when($from !== null, fn ($q) => $q->whereDate('created_at', '>=', $from))
            ->when($to !== null, fn ($q) => $q->whereDate('created_at', '<=', $to));
        $invoicedPoIds = SupplierInvoice::query()
            ->when($from !== null, fn ($q) => $q->whereDate('issue_date', '>=', $from))
            ->when($to !== null, fn ($q) => $q->whereDate('issue_date', '<=', $to))
            ->where('supplier_id', $supplier->id)
            ->pluck('purchase_order_id')->filter()->all();

        $invoiced = round((float) $entries->sum('debit'), 2);
        $paid = round((float) $entries->sum('credit'), 2);

        return [
            'supplier' => ['id' => (int) $supplier->id, 'name' => $supplier->name],
            'totals' => [
                'opening_balance' => round($opening, 2),
                'po_total' => round((float) (clone $poQuery)->sum('total'), 2),
                'invoiced' => $invoiced,
                'paid' => $paid,
                'balance_due' => round($opening + $invoiced - $paid, 2),
                'po_count' => (clone $poQuery)->count(),
                'invoice_count' => count($invoicedPoIds),
                'po_without_invoice' => (clone $poQuery)->whereNotIn('id', $invoicedPoIds)->count(),
                'payment_count' => SupplierPayment::query()->where('supplier_id', $supplier->id)->where('status', 'confirmed')
                    ->when($from !== null, fn ($q) => $q->whereDate('payment_date', '>=', $from))
                    ->when($to !== null, fn ($q) => $q->whereDate('payment_date', '<=', $to))->count(),
                'receipt_count' => SupplierReceipt::query()->where('supplier_id', $supplier->id)
                    ->when($from !== null, fn ($q) => $q->whereDate('receipt_date', '>=', $from))
                    ->when($to !== null, fn ($q) => $q->whereDate('receipt_date', '<=', $to))->count(),
            ],
            'rows' => $entries->map(fn (SupplierLedgerEntry $entry) => $entry->present())->values()->all(),
        ];
    }

    public function statement(Supplier $supplier, ?string $from = null, ?string $to = null): array
    {
        $query = SupplierLedgerEntry::query()->where('supplier_id', $supplier->id);
        $opening = $from === null ? 0.0 : (float) (clone $query)
            ->where('entry_date', '<', Carbon::parse($from)->startOfDay())
            ->selectRaw('COALESCE(SUM(debit - credit), 0) AS opening')->value('opening');

        $entries = (clone $query)
            ->when($from, fn ($q) => $q->whereDate('entry_date', '>=', $from))
            ->when($to, fn ($q) => $q->whereDate('entry_date', '<=', $to))
            ->orderBy('entry_date')->orderBy('id')->get();

        $account = $this->account($supplier);
        $invoices = SupplierInvoice::query()
            ->where('supplier_id', $supplier->id)
            ->whereIn('status', ['approved', 'partially_paid', 'overdue'])
            ->orderBy('due_date')
            ->get()
            ->map(fn (SupplierInvoice $invoice) => [
                'reference' => $invoice->reference,
                'invoice_number' => $invoice->invoice_number,
                'issue_date' => $invoice->issue_date?->toDateString(),
                'due_date' => $invoice->due_date?->toDateString(),
                'amount' => (float) $invoice->amount,
                'balance_due' => (float) $invoice->balance_due,
                'status' => $invoice->status,
            ])->all();

        return [
            'supplier' => ['name' => $supplier->name, 'address' => $supplier->address, 'email' => $supplier->email, 'phone' => $supplier->phone],
            'period_from' => $from,
            'period_to' => $to,
            'opening_balance' => round($opening, 2),
            'charges' => round((float) $entries->sum('debit'), 2),
            'payments' => round((float) $entries->sum('credit'), 2),
            'closing_balance' => round($opening + (float) $entries->sum('debit') - (float) $entries->sum('credit'), 2),
            'account_balance' => round((float) $account->balance, 2),
            'credit_balance' => round((float) $account->credit_balance, 2),
            'entries' => $entries->map(fn (SupplierLedgerEntry $entry) => $entry->present())->all(),
            'invoices' => $invoices,
        ];
    }

    public function invoicePayments(SupplierInvoice $invoice): array
    {
        return SupplierPaymentAllocation::query()
            ->with(['payment', 'allocator'])
            ->where('supplier_invoice_id', $invoice->id)
            ->orderBy('allocated_at')
            ->get()
            ->map(fn (SupplierPaymentAllocation $allocation) => [
                'id' => (int) $allocation->id,
                'payment_id' => (int) $allocation->supplier_payment_id,
                'reference' => $allocation->payment?->reference,
                'payment_date' => $allocation->payment?->payment_date?->toDateString(),
                'method' => $allocation->payment?->method,
                'amount' => (float) $allocation->amount,
                'status' => $allocation->payment?->status,
                'allocated_by' => $allocation->allocator?->name,
            ])->all();
    }

    public function invoiceDocument(SupplierInvoice $invoice): array
    {
        $invoice->loadMissing(['supplier', 'items', 'business', 'branch', 'approver', 'submitter']);

        return [
            'document_name' => 'Supplier Invoice',
            'reference' => $invoice->reference,
            'invoice_number' => $invoice->invoice_number,
            'source_reference' => $invoice->source_reference,
            'issue_date' => $invoice->issue_date?->toDateString(),
            'due_date' => $invoice->due_date?->toDateString(),
            'status' => $invoice->status,
            'supplier' => [
                'name' => $invoice->supplier?->name,
                'address' => $invoice->supplier?->address,
                'email' => $invoice->supplier?->email,
                'phone' => $invoice->supplier?->phone,
            ],
            'items' => $invoice->items->map(fn (SupplierInvoiceItem $item) => $item->present())->all(),
            'subtotal' => (float) $invoice->subtotal,
            'discount_total' => (float) $invoice->discount_total,
            'tax_total' => (float) $invoice->tax_total,
            'total' => (float) $invoice->amount,
            'amount_allocated' => (float) $invoice->amount_allocated,
            'balance_due' => (float) $invoice->balance_due,
            'submitted_by' => $invoice->submitter?->name,
            'approved_by' => $invoice->approver?->name,
            'approved_at' => $invoice->approved_at?->toIso8601String(),
            'notes' => $invoice->notes,
        ];
    }

    public function receiptDocument(SupplierReceipt $receipt): array
    {
        $receipt->loadMissing(['supplier', 'payment']);
        $allocations = $receipt->payment
            ? SupplierPaymentAllocation::query()->with('invoice')->where('supplier_payment_id', $receipt->supplier_payment_id)->get()
                ->map(fn (SupplierPaymentAllocation $allocation) => [
                    'reference' => $allocation->invoice?->reference,
                    'invoice_number' => $allocation->invoice?->invoice_number,
                    'amount' => (float) $allocation->amount,
                    'balance_after' => round(max(0, (float) ($allocation->invoice?->amount ?? 0) - (float) ($allocation->invoice?->amount_allocated ?? 0)), 2),
                ])->all()
            : [];

        return [
            'document_name' => 'Supplier Payment Receipt',
            'reference' => $receipt->reference,
            'payment_reference' => $receipt->payment?->reference,
            'bank_reference' => $receipt->payment?->bank_reference,
            'receipt_date' => $receipt->receipt_date?->toDateString(),
            'amount' => (float) $receipt->amount,
            'method' => $receipt->method,
            'supplier' => [
                'name' => $receipt->supplier?->name,
                'address' => $receipt->supplier?->address,
                'email' => $receipt->supplier?->email,
                'phone' => $receipt->supplier?->phone,
            ],
            'allocations' => $allocations,
            'unapplied_amount' => (float) ($receipt->payment?->unapplied_amount ?? 0),
            'snapshot' => $receipt->snapshot ?? [],
        ];
    }

    private function postEntry(
        SupplierAccount $account,
        string $type,
        float $debit,
        float $credit,
        string $date,
        string $reference,
        string $description,
        array $links,
        User $user,
    ): SupplierLedgerEntry {
        $balance = round((float) $account->balance + $debit - $credit, 2);

        return SupplierLedgerEntry::create(array_merge([
            'business_id' => $account->business_id,
            'branch_id' => TenantContext::branchId(),
            'supplier_id' => $account->supplier_id,
            'entry_date' => $date,
            'type' => $type,
            'debit' => $debit,
            'credit' => $credit,
            'balance_after' => $balance,
            'reference' => $reference,
            'description' => $description,
            'created_by' => $user->id,
        ], $links));
    }

    private function receiptSnapshot(SupplierPayment $payment): array
    {
        return [
            'payment' => [
                'reference' => $payment->reference,
                'amount' => (float) $payment->amount,
                'method' => $payment->method,
                'date' => $payment->payment_date?->toDateString(),
                'bank_reference' => $payment->bank_reference,
            ],
            'allocations' => $payment->allocations()->with('invoice')->get()
                ->map(fn (SupplierPaymentAllocation $allocation) => [
                    'reference' => $allocation->invoice?->reference,
                    'amount' => (float) $allocation->amount,
                ])->all(),
            'unapplied_amount' => (float) $payment->unapplied_amount,
        ];
    }

    private function notifyRole(string $permission, string $type, string $title, string $body, array $data, int $excludeUserId): void
    {
        User::query()->where('is_active', true)->where('business_id', TenantContext::businessId())->whereKeyNot($excludeUserId)->get()
            ->filter(fn (User $user) => $user->can($permission))
            ->each(fn (User $user) => Notification::notify((int) $user->id, $type, $title, $body, $data));
    }
}
