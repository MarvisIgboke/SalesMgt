<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ProductUnit extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'product_id', 'unit_id', 'name', 'conversion_factor',
        'is_base', 'cost_price', 'selling_price', 'barcode', 'is_active',
    ];

    protected function casts(): array
    {
        return [
            'conversion_factor' => 'float',
            'is_base' => 'boolean',
            'cost_price' => 'float',
            'selling_price' => 'float',
            'is_active' => 'boolean',
        ];
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'product_id' => (int) $this->product_id,
            'unit_id' => $this->unit_id === null ? null : (int) $this->unit_id,
            'name' => $this->name,
            'conversion_factor' => (float) $this->conversion_factor,
            'is_base' => (bool) $this->is_base,
            'cost_price' => $this->cost_price === null ? null : (float) $this->cost_price,
            'selling_price' => $this->selling_price === null ? null : (float) $this->selling_price,
            'barcode' => $this->barcode,
            'is_active' => (bool) $this->is_active,
        ];
    }
}
