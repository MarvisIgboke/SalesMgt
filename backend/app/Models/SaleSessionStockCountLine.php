<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SaleSessionStockCountLine extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'stock_count_id', 'product_id', 'variant_id',
        'product_name', 'sku', 'unit', 'department_id',
        'system_qty', 'counted_qty', 'variance_qty',
        'unit_cost', 'system_value', 'counted_value', 'variance_value',
        'auto_accepted', 'note',
    ];

    protected function casts(): array
    {
        return [
            'system_qty' => 'float',
            'counted_qty' => 'float',
            'variance_qty' => 'float',
            'unit_cost' => 'float',
            'system_value' => 'float',
            'counted_value' => 'float',
            'variance_value' => 'float',
            'auto_accepted' => 'boolean',
        ];
    }

    public function stockCount(): BelongsTo
    {
        return $this->belongsTo(SaleSessionStockCount::class);
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class);
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }
}
