<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CustomerInvoice extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'customer_id', 'customer_session_id', 'reference',
        'type', 'status', 'issue_date', 'due_date', 'subtotal', 'discount_total',
        'tax_total', 'total', 'amount_paid', 'balance_due', 'currency', 'notes',
        'issued_by', 'voided_by', 'void_reason',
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
            'amount_paid' => 'float',
            'balance_due' => 'float',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(CustomerSession::class, 'customer_session_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(CustomerInvoiceItem::class);
    }

    public function receipts(): HasMany
    {
        return $this->hasMany(CustomerReceipt::class);
    }

    public function present(bool $withItems = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'type' => $this->type,
            'status' => $this->status,
            'customer_id' => (int) $this->customer_id,
            'customer_name' => $this->customer?->name,
            'customer_session_id' => $this->customer_session_id === null ? null : (int) $this->customer_session_id,
            'issue_date' => $this->issue_date?->toDateString(),
            'due_date' => $this->due_date?->toDateString(),
            'subtotal' => (float) $this->subtotal,
            'discount_total' => (float) $this->discount_total,
            'tax_total' => (float) $this->tax_total,
            'total' => (float) $this->total,
            'amount_paid' => (float) $this->amount_paid,
            'balance_due' => (float) $this->balance_due,
            'currency' => $this->currency,
            'notes' => $this->notes,
            'void_reason' => $this->void_reason,
            'issued_by_name' => $this->issuedBy?->name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withItems) {
            $data['items'] = $this->items->map(fn (CustomerInvoiceItem $item) => $item->present())->all();
            $data['receipts'] = $this->receipts->map(fn (CustomerReceipt $receipt) => $receipt->present())->all();
        }

        return $data;
    }

    public function issuedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'issued_by');
    }
}
