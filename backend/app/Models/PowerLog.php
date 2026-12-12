<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PowerLog extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'power_source_id', 'started_at', 'stopped_at',
        'started_by', 'stopped_by', 'start_note', 'stop_note', 'status', 'duration_minutes',
    ];

    protected function casts(): array
    {
        return [
            'started_at' => 'datetime',
            'stopped_at' => 'datetime',
            'duration_minutes' => 'integer',
        ];
    }

    public function source(): BelongsTo
    {
        return $this->belongsTo(PowerSource::class, 'power_source_id');
    }

    public function starter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'started_by');
    }

    public function stopper(): BelongsTo
    {
        return $this->belongsTo(User::class, 'stopped_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'power_source_id' => (int) $this->power_source_id,
            'source_name' => $this->source?->name,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'started_at' => $this->started_at?->toIso8601String(),
            'stopped_at' => $this->stopped_at?->toIso8601String(),
            'started_by' => $this->started_by === null ? null : (int) $this->started_by,
            'stopped_by' => $this->stopped_by === null ? null : (int) $this->stopped_by,
            'started_by_name' => $this->starter?->name,
            'stopped_by_name' => $this->stopper?->name,
            'start_note' => $this->start_note,
            'stop_note' => $this->stop_note,
            'status' => $this->status,
            'duration_minutes' => (int) $this->duration_minutes,
            'elapsed_minutes' => $this->status === 'running'
                ? (int) $this->started_at->diffInMinutes(now())
                : (int) $this->duration_minutes,
        ];
    }
}
