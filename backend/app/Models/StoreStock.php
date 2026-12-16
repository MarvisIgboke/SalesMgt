<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StoreStock extends Model
{
    use BelongsToBusiness;

    protected $fillable = ['business_id', 'store_id', 'product_id', 'variant_id', 'quantity', 'avg_cost'];

    protected function casts(): array
    {
        return ['quantity' => 'float', 'avg_cost' => 'float'];
    }

    public function store(): BelongsTo
    {
        return $this->belongsTo(Store::class);
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'store_id' => (int) $this->store_id,
            'product_id' => (int) $this->product_id,
            'product_name' => $this->product?->name,
            'sku' => $this->product?->sku,
            'variant_id' => $this->variant_id === null ? null : (int) $this->variant_id,
            'variant_name' => $this->variant?->name,
            'quantity' => (float) $this->quantity,
            'avg_cost' => (float) $this->avg_cost,
            'value' => round((float) $this->quantity * (float) $this->avg_cost, 2),
            'is_low' => $this->product !== null && (float) $this->quantity <= (float) ($this->product->low_stock_threshold ?? 0),
        ];
    }
}
