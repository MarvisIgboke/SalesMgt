<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphTo;

class CustomerInvoiceItem extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'customer_invoice_id', 'line_no', 'source_type', 'source_id',
        'description', 'quantity', 'unit_price', 'line_total',
    ];

    protected function casts(): array
    {
        return ['quantity' => 'float', 'unit_price' => 'float', 'line_total' => 'float'];
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(CustomerInvoice::class, 'customer_invoice_id');
    }

    public function source(): MorphTo
    {
        return $this->morphTo();
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'line_no' => (int) $this->line_no,
            'source_type' => $this->source_type,
            'source_id' => (int) $this->source_id,
            'source_reference' => $this->source?->reference ?? null,
            'description' => $this->description,
            'quantity' => (float) $this->quantity,
            'unit_price' => (float) $this->unit_price,
            'line_total' => (float) $this->line_total,
        ];
    }
}
