<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class StoreReceipt extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'store_id', 'purchase_order_id', 'supplier_id', 'reference',
        'receipt_date', 'notes', 'created_by',
    ];

    protected function casts(): array
    {
        return ['receipt_date' => 'date'];
    }

    public function store(): BelongsTo
    {
        return $this->belongsTo(Store::class);
    }

    public function purchaseOrder(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrder::class);
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(StoreReceiptItem::class);
    }

    public function present(bool $withItems = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'store_id' => (int) $this->store_id,
            'purchase_order_id' => $this->purchase_order_id === null ? null : (int) $this->purchase_order_id,
            'purchase_order_reference' => $this->purchaseOrder?->reference,
            'supplier_id' => $this->supplier_id === null ? null : (int) $this->supplier_id,
            'supplier_name' => $this->supplier?->name,
            'receipt_date' => $this->receipt_date?->toDateString(),
            'notes' => $this->notes,
            'total' => round((float) $this->items()->sum('line_total'), 2),
            'units' => round((float) $this->items()->sum('quantity'), 2),
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withItems) {
            $data['items'] = $this->items->map(fn (StoreReceiptItem $item) => $item->present())->all();
        }

        return $data;
    }
}
