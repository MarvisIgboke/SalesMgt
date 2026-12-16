<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StoreLedgerEntry extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'store_id', 'entry_date', 'type', 'product_id', 'variant_id',
        'quantity', 'balance_after', 'reference', 'description', 'branch_id',
        'store_receipt_id', 'store_requisition_id', 'created_by',
    ];

    protected function casts(): array
    {
        return ['entry_date' => 'date', 'quantity' => 'float', 'balance_after' => 'float'];
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'date' => $this->entry_date?->toDateString(),
            'type' => $this->type,
            'product_id' => $this->product_id === null ? null : (int) $this->product_id,
            'product_name' => $this->product?->name,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'quantity' => (float) $this->quantity,
            'balance_after' => (float) $this->balance_after,
            'reference' => $this->reference,
            'description' => $this->description,
        ];
    }
}
