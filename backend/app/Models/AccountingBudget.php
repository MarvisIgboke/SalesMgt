<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AccountingBudget extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'period', 'account_id', 'amount', 'notes', 'created_by',
    ];

    protected function casts(): array
    {
        return ['period' => 'date', 'amount' => 'float'];
    }

    public function account(): BelongsTo
    {
        return $this->belongsTo(Account::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'period' => $this->period?->toDateString(),
            'account_id' => (int) $this->account_id,
            'account_code' => $this->account?->code,
            'account_name' => $this->account?->name,
            'account_type' => $this->account?->type,
            'amount' => round((float) $this->amount, 2),
            'notes' => $this->notes,
        ];
    }
}
