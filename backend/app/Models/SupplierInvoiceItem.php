<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SupplierInvoiceItem extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'supplier_invoice_id', 'line_no', 'product_id', 'source_type', 'source_id',
        'description', 'sku', 'quantity', 'unit_price', 'tax_rate', 'discount', 'line_total',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'float', 'unit_price' => 'float', 'tax_rate' => 'float',
            'discount' => 'float', 'line_total' => 'float',
        ];
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(SupplierInvoice::class, 'supplier_invoice_id');
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'line_no' => (int) $this->line_no,
            'product_id' => $this->product_id === null ? null : (int) $this->product_id,
            'source_type' => $this->source_type,
            'source_id' => $this->source_id === null ? null : (int) $this->source_id,
            'description' => $this->description,
            'product_name' => $this->product?->name,
            'sku' => $this->sku ?? $this->product?->sku,
            'quantity' => (float) $this->quantity,
            'unit_price' => (float) $this->unit_price,
            'tax_rate' => (float) $this->tax_rate,
            'discount' => (float) $this->discount,
            'line_total' => (float) $this->line_total,
        ];
    }
}
