<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PettyCashTransaction extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'petty_cash_account_id', 'reference', 'type', 'transaction_date',
        'amount', 'category', 'payee', 'description', 'receipt_path', 'created_by',
    ];

    protected function casts(): array
    {
        return ['transaction_date' => 'date', 'amount' => 'float'];
    }

    public function account(): BelongsTo
    {
        return $this->belongsTo(PettyCashAccount::class, 'petty_cash_account_id');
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
            'account_id' => (int) $this->petty_cash_account_id,
            'account_code' => $this->account?->code,
            'account_name' => $this->account?->name,
            'type' => $this->type,
            'date' => $this->transaction_date?->toDateString(),
            'amount' => round((float) $this->amount, 2),
            'category' => $this->category,
            'payee' => $this->payee,
            'description' => $this->description,
            'receipt_path' => $this->receipt_path,
            'created_by_name' => $this->creator?->name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
