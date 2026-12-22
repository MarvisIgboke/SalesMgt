<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CustomerDepositLedgerEntry extends Model
{
    use BelongsToBusiness;

    protected $table = 'customer_deposit_ledger_entries';

    protected $fillable = [
        'business_id', 'customer_deposit_id', 'customer_id', 'customer_session_id',
        'type', 'amount', 'balance_after', 'reference', 'sale_id', 'receipt_id',
        'description', 'created_by', 'happened_at',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'float',
            'balance_after' => 'float',
            'happened_at' => 'datetime',
        ];
    }

    public function deposit(): BelongsTo
    {
        return $this->belongsTo(CustomerDeposit::class, 'customer_deposit_id');
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(CustomerSession::class, 'customer_session_id');
    }

    public function receipt(): BelongsTo
    {
        return $this->belongsTo(CustomerReceipt::class, 'receipt_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'customer_deposit_id' => (int) $this->customer_deposit_id,
            'deposit_reference' => $this->deposit?->reference,
            'customer_id' => (int) $this->customer_id,
            'customer_name' => $this->customer?->name,
            'customer_session_id' => $this->customer_session_id === null ? null : (int) $this->customer_session_id,
            'session_reference' => $this->session?->reference,
            'type' => $this->type,
            'amount' => (float) $this->amount,
            'balance_after' => (float) $this->balance_after,
            'reference' => $this->reference,
            'sale_id' => $this->sale_id === null ? null : (int) $this->sale_id,
            'receipt_id' => $this->receipt_id === null ? null : (int) $this->receipt_id,
            'receipt_reference' => $this->receipt?->reference,
            'description' => $this->description,
            'created_by_name' => $this->creator?->name,
            'happened_at' => $this->happened_at?->toIso8601String(),
        ];
    }
}
