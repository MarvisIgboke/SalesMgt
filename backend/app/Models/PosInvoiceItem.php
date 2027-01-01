<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PosInvoiceItem extends Model
{
    protected $fillable = [
        'pos_invoice_id', 'product_id', 'variant_id', 'product_unit_id',
        'product_name', 'variant_name', 'sku', 'unit_name', 'quantity',
        'base_quantity', 'conversion_factor', 'base_unit_price', 'unit_price',
        'discount', 'tax', 'line_total',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'float',
            'base_quantity' => 'float',
            'conversion_factor' => 'float',
            'base_unit_price' => 'float',
            'unit_price' => 'float',
            'discount' => 'float',
            'tax' => 'float',
            'line_total' => 'float',
        ];
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(PosInvoice::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'product_id' => $this->product_id === null ? null : (int) $this->product_id,
            'variant_id' => $this->variant_id === null ? null : (int) $this->variant_id,
            'product_unit_id' => $this->product_unit_id === null ? null : (int) $this->product_unit_id,
            'product_name' => $this->product_name,
            'variant_name' => $this->variant_name,
            'sku' => $this->sku,
            'unit_name' => $this->unit_name,
            'quantity' => (float) $this->quantity,
            'base_quantity' => (float) $this->base_quantity,
            'conversion_factor' => (float) $this->conversion_factor,
            'base_unit_price' => (float) $this->base_unit_price,
            'unit_price' => (float) $this->unit_price,
            'discount' => (float) $this->discount,
            'tax' => (float) $this->tax,
            'line_total' => (float) $this->line_total,
        ];
    }
}
