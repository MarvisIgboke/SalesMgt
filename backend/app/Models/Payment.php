<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Payment extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'sale_id', 'customer_id', 'reference', 'method',
        'source', 'payment_group_id', 'customer_deposit_id', 'amount', 'currency',
        'split', 'status', 'bank_reference', 'notes', 'match_result', 'cash_received',
        'change_due', 'client_request_id', 'created_by', 'confirmed_by', 'confirmed_at',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'float',
            'split' => 'array',
            'match_result' => 'array',
            'cash_received' => 'float',
            'change_due' => 'float',
            'confirmed_at' => 'datetime',
        ];
    }

    public function sale(): BelongsTo
    {
        return $this->belongsTo(Sale::class);
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function receipt(): HasOne
    {
        return $this->hasOne(SaleReceipt::class, 'payment_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function allocations(): HasMany
    {
        return $this->hasMany(PaymentAllocation::class, 'payment_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'sale_id' => $this->sale_id === null ? null : (int) $this->sale_id,
            'sale_reference' => $this->sale?->reference,
            'customer_id' => $this->customer_id === null ? null : (int) $this->customer_id,
            'customer_name' => $this->customer?->name,
            'method' => $this->method,
            'source' => $this->source ?? 'pos_sale',
            'payment_group_id' => $this->payment_group_id === null ? null : (int) $this->payment_group_id,
            'customer_deposit_id' => $this->customer_deposit_id === null ? null : (int) $this->customer_deposit_id,
            'amount' => (float) $this->amount,
            'currency' => $this->currency ?? 'NGN',
            'status' => $this->status,
            'bank_reference' => $this->bank_reference,
            'notes' => $this->notes,
            'cash_received' => $this->cash_received === null ? null : (float) $this->cash_received,
            'change_due' => (float) $this->change_due,
            'receipt_id' => $this->receipt?->id,
            'receipt_reference' => $this->receipt?->reference,
            'created_by' => $this->created_by === null ? null : (int) $this->created_by,
            'confirmed_by' => $this->confirmed_by === null ? null : (int) $this->confirmed_by,
            'confirmed_at' => $this->confirmed_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
