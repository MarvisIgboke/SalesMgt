<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class BankAccount extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'code', 'name', 'account_number',
        'chart_account_id', 'opening_balance', 'status',
    ];

    protected function casts(): array
    {
        return ['opening_balance' => 'float'];
    }

    public function chartAccount(): BelongsTo
    {
        return $this->belongsTo(Account::class, 'chart_account_id');
    }

    public function statementLines(): HasMany
    {
        return $this->hasMany(BankStatementLine::class);
    }

    public function reconciliations(): HasMany
    {
        return $this->hasMany(BankReconciliation::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'code' => $this->code,
            'name' => $this->name,
            'account_number' => $this->account_number,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'chart_account_id' => (int) $this->chart_account_id,
            'chart_account_code' => $this->chartAccount?->code,
            'opening_balance' => round((float) $this->opening_balance, 2),
            'status' => $this->status,
        ];
    }
}
