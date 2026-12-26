<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SupplierLedgerEntry extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'supplier_id', 'entry_date', 'type', 'debit', 'credit',
        'balance_after', 'reference', 'description', 'supplier_invoice_id', 'purchase_order_id', 'supplier_payment_id',
        'supplier_receipt_id', 'credit_note_id', 'reversal_of', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'entry_date' => 'date', 'debit' => 'float', 'credit' => 'float', 'balance_after' => 'float',
        ];
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(SupplierInvoice::class, 'supplier_invoice_id');
    }

    public function purchaseOrder(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrder::class, 'purchase_order_id');
    }

    public function payment(): BelongsTo
    {
        return $this->belongsTo(SupplierPayment::class, 'supplier_payment_id');
    }

    public function receipt(): BelongsTo
    {
        return $this->belongsTo(SupplierReceipt::class, 'supplier_receipt_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'date' => $this->entry_date?->toDateString(),
            'created_at' => $this->created_at?->toIso8601String(),
            'type' => $this->type,
            'reference' => $this->reference,
            'description' => $this->description,
            'debit' => (float) $this->debit,
            'credit' => (float) $this->credit,
            'balance' => (float) $this->balance_after,
            'supplier_invoice_id' => $this->supplier_invoice_id,
            'purchase_order_id' => $this->purchase_order_id,
            'po_reference' => $this->purchaseOrder?->reference ?? $this->invoice?->source_reference,
            'invoice_reference' => $this->invoice?->reference,
            'payment_reference' => $this->payment?->reference,
            'receipt_reference' => $this->receipt?->reference,
            'attachment_path' => $this->payment?->attachment_path,
            'supplier_payment_id' => $this->supplier_payment_id,
            'supplier_receipt_id' => $this->supplier_receipt_id,
            'receipt_id' => $this->supplier_receipt_id,
            'credit_note_id' => $this->credit_note_id,
            'created_by' => $this->creator?->name,
        ];
    }
}
