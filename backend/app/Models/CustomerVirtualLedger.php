<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CustomerVirtualLedger extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'customer_id', 'reference', 'title', 'notes',
        'opening_balance', 'total_debit', 'total_credit', 'closing_balance',
        'balance_type', 'lines', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'opening_balance' => 'float',
            'total_debit' => 'float',
            'total_credit' => 'float',
            'closing_balance' => 'float',
            'lines' => 'array',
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

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'title' => $this->title,
            'notes' => $this->notes,
            'customer_id' => (int) $this->customer_id,
            'customer_name' => $this->customer?->name,
            'customer_account_code' => $this->customer !== null ? 'CUST-'.str_pad((string) $this->customer->id, 4, '0', STR_PAD_LEFT) : null,
            'customer_tier' => $this->customer?->tier,
            'customer_phone' => $this->customer?->phone,
            'customer_address' => $this->customer?->address,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'branch_name' => $this->branch?->name,
            'opening_balance' => (float) $this->opening_balance,
            'total_debit' => (float) $this->total_debit,
            'total_credit' => (float) $this->total_credit,
            'closing_balance' => (float) $this->closing_balance,
            'balance_type' => $this->balance_type,
            'lines' => $this->lines ?? [],
            'created_by_name' => $this->creator?->name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
