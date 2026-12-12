<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PowerDailySummary extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'power_source_id', 'date', 'total_on_minutes',
        'total_off_minutes', 'sessions', 'longest_on_minutes', 'estimated_cost', 'computed_at',
    ];

    protected function casts(): array
    {
        return [
            'date' => 'date',
            'estimated_cost' => 'float',
            'computed_at' => 'datetime',
        ];
    }

    public function source(): BelongsTo
    {
        return $this->belongsTo(PowerSource::class, 'power_source_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'date' => $this->date?->toDateString(),
            'power_source_id' => (int) $this->power_source_id,
            'source_name' => $this->source?->name,
            'source_type' => $this->source?->type,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'branch_name' => $this->branch?->name,
            'total_on_minutes' => (int) $this->total_on_minutes,
            'total_off_minutes' => (int) $this->total_off_minutes,
            'sessions' => (int) $this->sessions,
            'longest_on_minutes' => (int) $this->longest_on_minutes,
            'estimated_cost' => (float) $this->estimated_cost,
        ];
    }
}
