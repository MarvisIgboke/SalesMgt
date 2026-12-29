<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CustomerDeposit extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'customer_id', 'opened_session_id', 'reference',
        'amount', 'available_balance', 'total_deducted', 'total_refunded',
        'status', 'method', 'notes', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'float',
            'available_balance' => 'float',
            'total_deducted' => 'float',
            'total_refunded' => 'float',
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

    public function openedSession(): BelongsTo
    {
        return $this->belongsTo(CustomerSession::class, 'opened_session_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function ledgerEntries(): HasMany
    {
        return $this->hasMany(CustomerDepositLedgerEntry::class, 'customer_deposit_id')->orderBy('id');
    }

    public function receipts(): HasMany
    {
        return $this->hasMany(CustomerReceipt::class, 'customer_deposit_id');
    }

    public function present(bool $withLedger = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'customer_id' => (int) $this->customer_id,
            'customer_name' => $this->customer?->name,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'branch_name' => $this->branch?->name,
            'opened_session_id' => $this->opened_session_id === null ? null : (int) $this->opened_session_id,
            'opened_session_reference' => $this->openedSession?->reference,
            'amount' => (float) $this->amount,
            'available_balance' => (float) $this->available_balance,
            'total_deducted' => (float) $this->total_deducted,
            'total_refunded' => (float) $this->total_refunded,
            'status' => $this->status,
            'method' => $this->method,
            'notes' => $this->notes,
            'created_by_name' => $this->creator?->name,
            'receipt_id' => $this->receipts()->where('type', 'deposit')->value('id'),
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withLedger) {
            $data['ledger'] = $this->ledgerEntries()->get()->map(fn (CustomerDepositLedgerEntry $row) => $row->present())->all();
            $data['receipts'] = $this->receipts()->get()->map(fn (CustomerReceipt $receipt) => $receipt->present())->all();
        }

        return $data;
    }
}
