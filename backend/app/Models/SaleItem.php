<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SaleItem extends Model
{
    protected $fillable = [
        'sale_id', 'product_id', 'is_service', 'variant_id', 'name', 'variant_name', 'sku',
        'quantity', 'unit_price', 'cost_price', 'discount', 'tax', 'line_total',
        'unit_name', 'unit_quantity', 'conversion_factor',
    ];

    protected function casts(): array
    {
        return [
            'is_service' => 'boolean',
            'quantity' => 'float',
            'unit_price' => 'float',
            'cost_price' => 'float',
            'discount' => 'float',
            'tax' => 'float',
            'line_total' => 'float',
        ];
    }

    public function sale(): BelongsTo
    {
        return $this->belongsTo(Sale::class);
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function refundItems(): HasMany
    {
        return $this->hasMany(RefundItem::class);
    }
}