<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SaleSessionStockCount extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'sale_session_id', 'reference', 'phase',
        'department_id', 'department_name',
        'system_qty_total', 'counted_qty_total', 'variance_qty_total',
        'system_value_total', 'counted_value_total', 'variance_value_total',
        'line_count', 'discrepancy_count',
        'expected_closing_qty', 'variance_vs_expected_qty', 'system_drift_qty',
        'confirmed_by', 'confirmed_at', 'snapshot_at', 'notes',
        'adjustments_posted_at', 'adjustments_posted_by', 'adjustment_ids', 'stale_snapshot',
    ];

    protected function casts(): array
    {
        return [
            'system_qty_total' => 'float',
            'counted_qty_total' => 'float',
            'variance_qty_total' => 'float',
            'system_value_total' => 'float',
            'counted_value_total' => 'float',
            'variance_value_total' => 'float',
            'expected_closing_qty' => 'float',
            'variance_vs_expected_qty' => 'float',
            'system_drift_qty' => 'float',
            'confirmed_at' => 'datetime',
            'snapshot_at' => 'datetime',
            'adjustments_posted_at' => 'datetime',
            'adjustment_ids' => 'array',
            'stale_snapshot' => 'boolean',
        ];
    }

    public function saleSession(): BelongsTo
    {
        return $this->belongsTo(SaleSession::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function confirmedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'confirmed_by');
    }

    public function lines(): HasMany
    {
        return $this->hasMany(SaleSessionStockCountLine::class, 'stock_count_id');
    }
}
