<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AuditLine extends Model
{
    protected $fillable = [
        'audit_id', 'vault', 'product_id', 'variant_id', 'batch_id',
        'batch_number', 'expiry_date', 'freshness_date',
        'product_name', 'sku', 'category',
        'system_qty', 'counted_qty', 'variance_qty', 'unit_cost', 'system_value',
        'counted_value', 'variance_value', 'note',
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
            'expiry_date' => 'date',
            'freshness_date' => 'date',
        ];
    }

    public function audit(): BelongsTo
    {
        return $this->belongsTo(Audit::class);
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'product_id' => $this->product_id === null ? null : (int) $this->product_id,
            'variant_id' => $this->variant_id === null ? null : (int) $this->variant_id,
            'vault' => $this->vault,
            'batch_id' => $this->batch_id === null ? null : (int) $this->batch_id,
            'batch_number' => $this->batch_number,
            'expiry_date' => $this->expiry_date?->toDateString(),
            'freshness_date' => $this->freshness_date?->toDateString(),
            'product_name' => $this->product_name,
            'sku' => $this->sku,
            'category' => $this->category,
            'system_qty' => (float) $this->system_qty,
            'counted_qty' => $this->counted_qty === null ? null : (float) $this->counted_qty,
            'variance_qty' => (float) $this->variance_qty,
            'unit_cost' => (float) $this->unit_cost,
            'system_value' => (float) $this->system_value,
            'counted_value' => (float) $this->counted_value,
            'variance_value' => (float) $this->variance_value,
            'note' => $this->note,
        ];
    }
}
