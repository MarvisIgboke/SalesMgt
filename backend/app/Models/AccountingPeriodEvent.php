<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AccountingPeriodEvent extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'period', 'event', 'actor_id', 'notes', 'metadata',
    ];

    protected function casts(): array
    {
        return ['period' => 'date', 'metadata' => 'array'];
    }

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'period' => $this->period?->toDateString(),
            'event' => $this->event,
            'actor_name' => $this->actor?->name,
            'notes' => $this->notes,
            'metadata' => $this->metadata,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
