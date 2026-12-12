<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AuditExecution extends Model
{
    protected $fillable = ['audit_id', 'audit_line_id', 'stock_adjustment_id', 'quantity', 'created_by'];

    protected function casts(): array
    {
        return ['quantity' => 'float'];
    }

    public function line(): BelongsTo
    {
        return $this->belongsTo(AuditLine::class, 'audit_line_id');
    }

    public function adjustment(): BelongsTo
    {
        return $this->belongsTo(\App\Models\StockAdjustment::class, 'stock_adjustment_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'audit_line_id' => (int) $this->audit_line_id,
            'product_name' => $this->line?->product_name,
            'quantity' => (float) $this->quantity,
            'stock_adjustment_id' => $this->stock_adjustment_id === null ? null : (int) $this->stock_adjustment_id,
            'reference' => $this->stock_adjustment_id === null ? null : 'ADJ-'.$this->stock_adjustment_id,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
