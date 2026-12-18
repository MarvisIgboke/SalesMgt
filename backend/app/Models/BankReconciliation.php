<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BankReconciliation extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'bank_account_id', 'reconciliation_date', 'statement_balance',
        'system_balance', 'variance', 'matched_count', 'unmatched_count', 'notes',
        'reconciled_by',
    ];

    protected function casts(): array
    {
        return [
            'reconciliation_date' => 'date',
            'statement_balance' => 'float',
            'system_balance' => 'float',
            'variance' => 'float',
        ];
    }

    public function bankAccount(): BelongsTo
    {
        return $this->belongsTo(BankAccount::class, 'bank_account_id');
    }

    public function reconciler(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reconciled_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'account_id' => (int) $this->bank_account_id,
            'account_code' => $this->bankAccount?->code,
            'account_name' => $this->bankAccount?->name,
            'date' => $this->reconciliation_date?->toDateString(),
            'statement_balance' => round((float) $this->statement_balance, 2),
            'system_balance' => round((float) $this->system_balance, 2),
            'variance' => round((float) $this->variance, 2),
            'matched_count' => (int) $this->matched_count,
            'unmatched_count' => (int) $this->unmatched_count,
            'notes' => $this->notes,
            'reconciled_by_name' => $this->reconciler?->name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
