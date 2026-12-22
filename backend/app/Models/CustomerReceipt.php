<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CustomerReceipt extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'customer_id', 'customer_invoice_id',
        'customer_payment_id', 'customer_deposit_id', 'sale_id', 'reference', 'type', 'receipt_date', 'amount',
        'method', 'currency', 'payee_name', 'snapshot', 'issued_by',
    ];

    protected function casts(): array
    {
        return ['receipt_date' => 'date', 'amount' => 'float', 'snapshot' => 'array'];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(CustomerInvoice::class, 'customer_invoice_id');
    }

    public function payment(): BelongsTo
    {
        return $this->belongsTo(CustomerPayment::class, 'customer_payment_id');
    }

    public function deposit(): BelongsTo
    {
        return $this->belongsTo(CustomerDeposit::class, 'customer_deposit_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'type' => $this->type ?? 'payment',
            'customer_deposit_id' => $this->customer_deposit_id === null ? null : (int) $this->customer_deposit_id,
            'deposit_reference' => $this->deposit?->reference,
            'receipt_date' => $this->receipt_date?->toDateString(),
            'customer_id' => (int) $this->customer_id,
            'customer_name' => $this->customer?->name,
            'customer_invoice_id' => $this->customer_invoice_id === null ? null : (int) $this->customer_invoice_id,
            'customer_payment_id' => $this->customer_payment_id === null ? null : (int) $this->customer_payment_id,
            'sale_id' => $this->sale_id === null ? null : (int) $this->sale_id,
            'amount' => (float) $this->amount,
            'method' => $this->method,
            'currency' => $this->currency,
            'payee_name' => $this->payee_name,
            'snapshot' => $this->snapshot ?? [],
            'issued_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
