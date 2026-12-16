<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SupplierInvoice extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'supplier_id', 'business_id', 'purchase_order_id', 'invoice_number', 'reference',
        'source', 'source_reference', 'issue_date', 'amount', 'currency', 'subtotal',
        'discount_total', 'tax_total', 'amount_allocated', 'balance_due', 'status', 'due_date',
        'submitted_by', 'approved_by', 'approved_at', 'attachment_path', 'notes', 'void_reason',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'float',
            'subtotal' => 'float',
            'discount_total' => 'float',
            'tax_total' => 'float',
            'amount_allocated' => 'float',
            'balance_due' => 'float',
            'due_date' => 'date',
            'issue_date' => 'date',
            'approved_at' => 'datetime',
        ];
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function purchaseOrder(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrder::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(SupplierInvoiceItem::class);
    }

    public function allocations(): HasMany
    {
        return $this->hasMany(SupplierPaymentAllocation::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(SupplierPayment::class, 'invoice_id');
    }

    public function ledgerEntries(): HasMany
    {
        return $this->hasMany(SupplierLedgerEntry::class);
    }

    public function submitter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'submitted_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function present(bool $withItems = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'invoice_number' => $this->invoice_number,
            'supplier_id' => (int) $this->supplier_id,
            'supplier_name' => $this->supplier?->name,
            'source' => $this->source,
            'source_reference' => $this->source_reference,
            'issue_date' => $this->issue_date?->toDateString(),
            'due_date' => $this->due_date?->toDateString(),
            'status' => $this->status,
            'currency' => $this->currency,
            'subtotal' => (float) $this->subtotal,
            'discount_total' => (float) $this->discount_total,
            'tax_total' => (float) $this->tax_total,
            'amount' => (float) $this->amount,
            'total' => (float) $this->amount,
            'amount_allocated' => (float) $this->amount_allocated,
            'balance_due' => (float) $this->balance_due,
            'notes' => $this->notes,
            'void_reason' => $this->void_reason,
            'submitted_by_name' => $this->submitter?->name,
            'approved_by_name' => $this->approver?->name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withItems) {
            $data['items'] = $this->items->map(fn (SupplierInvoiceItem $item) => $item->present())->all();
            $data['allocations'] = $this->allocations()->with('payment')->orderBy('allocated_at')->get()
                ->map(fn (SupplierPaymentAllocation $allocation) => [
                    'id' => (int) $allocation->id,
                    'payment_id' => (int) $allocation->supplier_payment_id,
                    'payment_reference' => $allocation->payment?->reference,
                    'amount' => (float) $allocation->amount,
                    'allocated_at' => $allocation->allocated_at?->toIso8601String(),
                    'allocated_by_name' => $allocation->allocator?->name,
                ])->all();
        }

        return $data;
    }
}
