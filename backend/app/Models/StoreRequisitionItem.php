<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StoreRequisitionItem extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'store_requisition_id', 'product_id', 'variant_id',
        'requested_qty', 'approved_qty', 'issued_qty', 'unit_cost', 'notes',
    ];

    protected function casts(): array
    {
        return ['requested_qty' => 'float', 'approved_qty' => 'float', 'issued_qty' => 'float', 'unit_cost' => 'float'];
    }

    public function requisition(): BelongsTo
    {
        return $this->belongsTo(StoreRequisition::class, 'store_requisition_id');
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
            'requested_qty' => (float) $this->requested_qty,
            'approved_qty' => (float) $this->approved_qty,
            'issued_qty' => (float) $this->issued_qty,
            'balance_qty' => round((float) $this->requested_qty - (float) $this->issued_qty, 2),
            'unit_cost' => (float) $this->unit_cost,
            'notes' => $this->notes,
        ];
    }
}
