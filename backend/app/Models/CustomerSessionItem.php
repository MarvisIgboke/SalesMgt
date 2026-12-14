<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphTo;

class CustomerSessionItem extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'customer_session_id', 'source_type', 'source_id',
        'transaction_type', 'amount', 'currency', 'attached_by', 'attached_at',
    ];

    protected function casts(): array
    {
        return ['amount' => 'float', 'attached_at' => 'datetime'];
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(CustomerSession::class, 'customer_session_id');
    }

    public function source(): MorphTo
    {
        return $this->morphTo();
    }

    public function attachedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'attached_by');
    }

    public function present(): array
    {
        $source = $this->source;

        return [
            'id' => (int) $this->id,
            'customer_session_id' => (int) $this->customer_session_id,
            'source_type' => $this->source_type,
            'source_id' => (int) $this->source_id,
            'source_reference' => $source?->reference ?? null,
            'description' => $source?->description ?? $source?->notes ?? ucfirst($this->source_type),
            'transaction_type' => $this->transaction_type,
            'amount' => (float) $this->amount,
            'currency' => $this->currency,
            'attached_by_name' => $this->attachedBy?->name,
            'attached_at' => $this->attached_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
