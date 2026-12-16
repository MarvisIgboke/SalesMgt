<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class StoreRequisition extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'store_id', 'branch_id', 'reference', 'status',
        'requested_by', 'approved_by', 'approved_at', 'notes',
    ];

    protected function casts(): array
    {
        return ['approved_at' => 'datetime'];
    }

    public function store(): BelongsTo
    {
        return $this->belongsTo(Store::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function requester(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function items(): HasMany
    {
        return $this->hasMany(StoreRequisitionItem::class);
    }

    public function present(bool $withItems = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'store_id' => (int) $this->store_id,
            'branch_id' => (int) $this->branch_id,
            'branch_name' => $this->branch?->name,
            'status' => $this->status,
            'requested_by_name' => $this->requester?->name,
            'approved_by_name' => $this->approver?->name,
            'approved_at' => $this->approved_at?->toIso8601String(),
            'notes' => $this->notes,
            'requested_units' => round((float) $this->items()->sum('requested_qty'), 2),
            'issued_units' => round((float) $this->items()->sum('issued_qty'), 2),
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withItems) {
            $data['items'] = $this->items->map(fn (StoreRequisitionItem $item) => $item->present())->all();
        }

        return $data;
    }
}
