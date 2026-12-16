<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StoreReceiptItem extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'store_receipt_id', 'product_id', 'variant_id', 'quantity',
        'unit_cost', 'line_total', 'batch_number', 'expiry_date',
    ];

    protected function casts(): array
    {
        return ['quantity' => 'float', 'unit_cost' => 'float', 'line_total' => 'float', 'expiry_date' => 'date'];
    }

    public function receipt(): BelongsTo
    {
        return $this->belongsTo(StoreReceipt::class, 'store_receipt_id');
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
            'product_id' => (int) $this->product_id,
            'product_name' => $this->product?->name,
            'sku' => $this->product?->sku,
            'variant_id' => $this->variant_id === null ? null : (int) $this->variant_id,
            'variant_name' => $this->variant?->name,
            'quantity' => (float) $this->quantity,
            'unit_cost' => (float) $this->unit_cost,
            'line_total' => (float) $this->line_total,
            'batch_number' => $this->batch_number,
            'expiry_date' => $this->expiry_date?->toDateString(),
        ];
    }
}
