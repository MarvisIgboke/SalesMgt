<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FixedAsset extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'asset_code', 'name', 'category', 'chart_account_id',
        'accumulated_account_id', 'expense_account_id', 'acquisition_date', 'cost',
        'residual_value', 'useful_life_months', 'accumulated_depreciation', 'status',
        'disposal_date', 'disposal_proceeds', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'acquisition_date' => 'date',
            'disposal_date' => 'date',
            'cost' => 'float',
            'residual_value' => 'float',
            'accumulated_depreciation' => 'float',
            'disposal_proceeds' => 'float',
        ];
    }

    public function chartAccount(): BelongsTo
    {
        return $this->belongsTo(Account::class, 'chart_account_id');
    }

    public function accumulatedAccount(): BelongsTo
    {
        return $this->belongsTo(Account::class, 'accumulated_account_id');
    }

    public function expenseAccount(): BelongsTo
    {
        return $this->belongsTo(Account::class, 'expense_account_id');
    }

    public function monthlyDepreciation(): float
    {
        $depreciable = max(0, (float) $this->cost - (float) $this->residual_value);

        return $this->useful_life_months > 0
            ? round($depreciable / $this->useful_life_months, 2)
            : 0.0;
    }

    public function netBookValue(): float
    {
        return round((float) $this->cost - (float) $this->accumulated_depreciation, 2);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'code' => $this->asset_code,
            'name' => $this->name,
            'category' => $this->category,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'chart_account_code' => $this->chartAccount?->code,
            'acquisition_date' => $this->acquisition_date?->toDateString(),
            'cost' => round((float) $this->cost, 2),
            'residual_value' => round((float) $this->residual_value, 2),
            'useful_life_months' => (int) $this->useful_life_months,
            'monthly_depreciation' => $this->monthlyDepreciation(),
            'accumulated_depreciation' => round((float) $this->accumulated_depreciation, 2),
            'net_book_value' => $this->netBookValue(),
            'status' => $this->status,
            'disposal_date' => $this->disposal_date?->toDateString(),
            'disposal_proceeds' => $this->disposal_proceeds === null ? null : round((float) $this->disposal_proceeds, 2),
        ];
    }
}
