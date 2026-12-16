<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SupplierReceipt extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'supplier_id', 'supplier_payment_id', 'reference',
        'receipt_date', 'amount', 'currency', 'method', 'snapshot', 'issued_by', 'voided_at',
    ];

    protected function casts(): array
    {
        return ['receipt_date' => 'date', 'amount' => 'float', 'snapshot' => 'array', 'voided_at' => 'datetime'];
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function payment(): BelongsTo
    {
        return $this->belongsTo(SupplierPayment::class, 'supplier_payment_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'receipt_date' => $this->receipt_date?->toDateString(),
            'supplier_id' => (int) $this->supplier_id,
            'supplier_name' => $this->supplier?->name,
            'supplier_payment_id' => (int) $this->supplier_payment_id,
            'amount' => (float) $this->amount,
            'method' => $this->method,
            'currency' => $this->currency,
            'snapshot' => $this->snapshot ?? [],
            'voided' => $this->voided_at !== null,
        ];
    }
}
