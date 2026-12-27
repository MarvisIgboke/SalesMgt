<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SaleReceipt extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'payment_id', 'sale_id', 'customer_id',
        'reference', 'receipt_date', 'amount', 'method', 'currency', 'status',
        'issued_by', 'issued_at', 'snapshot', 'replaces_receipt_id', 'voided_by', 'voided_at',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'float',
            'receipt_date' => 'date',
            'issued_at' => 'datetime',
            'voided_at' => 'datetime',
            'snapshot' => 'array',
        ];
    }

    public function payment(): BelongsTo
    {
        return $this->belongsTo(Payment::class);
    }

    public function sale(): BelongsTo
    {
        return $this->belongsTo(Sale::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'payment_id' => (int) $this->payment_id,
            'payment_reference' => $this->payment?->reference,
            'sale_id' => $this->sale_id === null ? null : (int) $this->sale_id,
            'sale_reference' => $this->sale?->reference,
            'receipt_date' => $this->receipt_date?->toDateString(),
            'amount' => (float) $this->amount,
            'method' => $this->method,
            'currency' => $this->currency,
            'status' => $this->status,
            'issued_by' => $this->issued_by === null ? null : (int) $this->issued_by,
            'issued_at' => $this->issued_at?->toIso8601String(),
            'voided_at' => $this->voided_at?->toIso8601String(),
            'snapshot' => $this->snapshot ?? [],
        ];
    }
}
