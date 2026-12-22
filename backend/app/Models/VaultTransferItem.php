<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class VaultTransferItem extends Model
{
    protected $fillable = [
        'business_id', 'vault_transfer_id', 'product_id', 'variant_id', 'batch_id', 'quantity',
    ];

    protected function casts(): array
    {
        return ['quantity' => 'float'];
    }

    public function transfer(): BelongsTo
    {
        return $this->belongsTo(VaultTransfer::class, 'vault_transfer_id');
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class, 'variant_id');
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(StockBatch::class, 'batch_id');
    }
}
