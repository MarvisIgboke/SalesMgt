<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PurchaseItem extends Model
{
    protected $fillable = [
        'purchase_order_id', 'product_id', 'variant_id', 'quantity', 'unit_cost',
        'unit_name', 'conversion_factor', 'base_quantity',
        'batch_number', 'manufacturing_date', 'expiry_date', 'freshness_date',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'float',
            'unit_cost' => 'float',
            'conversion_factor' => 'float',
            'base_quantity' => 'float',
            'manufacturing_date' => 'date',
            'expiry_date' => 'date',
            'freshness_date' => 'date',
        ];
    }

    public function purchaseOrder(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrder::class);
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }
}