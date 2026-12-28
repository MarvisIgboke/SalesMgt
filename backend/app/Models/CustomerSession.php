<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class CustomerSession extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'customer_id', 'reference', 'title', 'sale_limit',
        'allowed_department_ids', 'status', 'opened_by', 'closed_by', 'opened_at',
        'closed_at', 'cancel_reason', 'notes',
    ];

    protected function casts(): array
    {
        return [
            'sale_limit' => 'float',
            'allowed_department_ids' => 'array',
            'opened_at' => 'datetime',
            'closed_at' => 'datetime',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function opener(): BelongsTo
    {
        return $this->belongsTo(User::class, 'opened_by');
    }

    public function closer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'closed_by');
    }

    public function items(): HasMany
    {
        return $this->hasMany(CustomerSessionItem::class);
    }

    public function report(): HasOne
    {
        return $this->hasOne(CustomerSessionReport::class)->latestOfMany('revision');
    }

    public function present(): array
    {
        $items = $this->relationLoaded('items') ? $this->items : $this->items()->with('source')->get();
        $visible = $items->filter(function (CustomerSessionItem $item): bool {
            if ($item->source_type !== 'sale') {
                return true;
            }
            $sale = $item->source;
            if (! $sale instanceof Sale) {
                return false;
            }
            if (in_array($sale->status, ['cancelled', 'awaiting_approval'], true)) {
                return false;
            }
            if ((bool) $sale->requires_approval && $sale->verification_status !== 'approved') {
                return false;
            }

            return true;
        });

        $sales = (float) $visible->where('transaction_type', 'sale')->sum('amount');
        $payments = (float) $visible->where('transaction_type', 'payment')->sum('amount');

        return [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'title' => $this->title,
            'sale_limit' => $this->sale_limit === null ? null : (float) $this->sale_limit,
            'allowed_department_ids' => $this->allowed_department_ids ?? [],
            'status' => $this->status,
            'customer_id' => (int) $this->customer_id,
            'customer_name' => $this->customer?->name,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'branch_name' => $this->branch?->name,
            'opened_by_name' => $this->opener?->name,
            'closed_by_name' => $this->closer?->name,
            'opened_at' => $this->opened_at?->toIso8601String(),
            'closed_at' => $this->closed_at?->toIso8601String(),
            'notes' => $this->notes,
            'cancel_reason' => $this->cancel_reason,
            'total_transactions' => $visible->count(),
            'total_sales' => round($sales, 2),
            'total_payments' => round(abs($payments), 2),
            'net_position' => round($sales + $payments, 2),
            'has_report' => $this->report()->exists(),
        ];
    }
}
