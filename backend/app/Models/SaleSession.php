<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SaleSession extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'shift_id', 'user_id', 'closed_by', 'reference', 'status', 'approval_status',
        'opened_at', 'closed_at',
        'opening_balance', 'closing_amount', 'expected_cash', 'variance',
        'opening_stock_qty', 'opening_stock_value', 'closing_stock_qty', 'closing_stock_value', 'stock_variance',
        'opening_counted_qty', 'opening_counted_value', 'opening_variance_qty', 'opening_variance_value',
        'closing_counted_qty', 'closing_counted_value', 'closing_variance_qty', 'closing_variance_value',
        'sales_total', 'sales_count', 'notes',
        'gps_lat', 'gps_lng', 'gps_source', 'gps_distance_m',
    ];

    protected function casts(): array
    {
        return [
            'opened_at' => 'datetime',
            'closed_at' => 'datetime',
            'opening_balance' => 'float',
            'closing_amount' => 'float',
            'expected_cash' => 'float',
            'variance' => 'float',
            'opening_stock_qty' => 'float',
            'opening_stock_value' => 'float',
            'closing_stock_qty' => 'float',
            'closing_stock_value' => 'float',
            'stock_variance' => 'float',
            'opening_counted_qty' => 'float',
            'opening_counted_value' => 'float',
            'opening_variance_qty' => 'float',
            'opening_variance_value' => 'float',
            'closing_counted_qty' => 'float',
            'closing_counted_value' => 'float',
            'closing_variance_qty' => 'float',
            'closing_variance_value' => 'float',
            'sales_total' => 'float',
            'sales_count' => 'integer',
        ];
    }

    public function shift(): BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    /** The Sales Representative who owns this sale session. */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function closedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'closed_by');
    }

    public function sales(): HasMany
    {
        return $this->hasMany(Sale::class);
    }

    public function movements(): HasMany
    {
        return $this->hasMany(ShiftCashMovement::class);
    }

    public function stockCounts(): HasMany
    {
        return $this->hasMany(SaleSessionStockCount::class);
    }
}
