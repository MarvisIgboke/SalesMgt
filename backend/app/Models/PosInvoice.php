<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PosInvoice extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'reference', 'customer_id', 'customer_session_id',
        'shift_id', 'sale_session_id', 'issued_by', 'status', 'issue_date', 'due_date',
        'subtotal', 'discount_total', 'tax_total', 'total', 'currency', 'payment_method',
        'payment_reference', 'notes', 'rejection_reason', 'approved_by', 'approved_at',
        'sale_id', 'payment_id',
    ];

    protected function casts(): array
    {
        return [
            'issue_date' => 'date',
            'due_date' => 'date',
            'subtotal' => 'float',
            'discount_total' => 'float',
            'tax_total' => 'float',
            'total' => 'float',
            'approved_at' => 'datetime',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function issuer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'issued_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function sale(): BelongsTo
    {
        return $this->belongsTo(Sale::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(PosInvoiceItem::class);
    }

    public function present(bool $withItems = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'status' => $this->status,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'branch_name' => $this->branch?->name,
            'customer_id' => (int) $this->customer_id,
            'customer_name' => $this->customer?->name,
            'customer_email' => $this->customer?->email,
            'customer_phone' => $this->customer?->phone,
            'customer_address' => $this->customer?->address,
            'issued_by' => $this->issued_by === null ? null : (int) $this->issued_by,
            'issued_by_name' => $this->issuer?->name,
            'issue_date' => $this->issue_date?->toDateString(),
            'due_date' => $this->due_date?->toDateString(),
            'subtotal' => (float) $this->subtotal,
            'discount_total' => (float) $this->discount_total,
            'tax_total' => (float) $this->tax_total,
            'total' => (float) $this->total,
            'currency' => $this->currency ?? 'NGN',
            'payment_method' => $this->payment_method,
            'notes' => $this->notes,
            'rejection_reason' => $this->rejection_reason,
            'approved_by' => $this->approved_by === null ? null : (int) $this->approved_by,
            'approved_by_name' => $this->approver?->name,
            'approved_at' => $this->approved_at?->toIso8601String(),
            'sale_id' => $this->sale_id === null ? null : (int) $this->sale_id,
            'sale_reference' => $this->sale?->reference,
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withItems) {
            $data['items'] = $this->items->map(fn (PosInvoiceItem $item) => $item->present())->values()->all();
        }

        return $data;
    }
}
