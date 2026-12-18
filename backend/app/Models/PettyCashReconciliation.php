<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PettyCashReconciliation extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'petty_cash_account_id', 'reconciliation_date',
        'counted_amount', 'system_amount', 'variance', 'notes', 'reconciled_by',
    ];

    protected function casts(): array
    {
        return [
            'reconciliation_date' => 'date',
            'counted_amount' => 'float',
            'system_amount' => 'float',
            'variance' => 'float',
        ];
    }

    public function account(): BelongsTo
    {
        return $this->belongsTo(PettyCashAccount::class, 'petty_cash_account_id');
    }

    public function reconciler(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reconciled_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'account_id' => (int) $this->petty_cash_account_id,
            'account_code' => $this->account?->code,
            'account_name' => $this->account?->name,
            'date' => $this->reconciliation_date?->toDateString(),
            'counted_amount' => round((float) $this->counted_amount, 2),
            'system_amount' => round((float) $this->system_amount, 2),
            'variance' => round((float) $this->variance, 2),
            'notes' => $this->notes,
            'reconciled_by_name' => $this->reconciler?->name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
