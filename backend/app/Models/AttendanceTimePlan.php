<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class AttendanceTimePlan extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'name', 'description', 'workdays', 'duty_hours',
        'clock_in_from', 'clock_in_to', 'clock_out_from', 'clock_out_to',
        'late_after', 'early_out_before', 'is_default', 'is_active', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'workdays' => 'array',
            'duty_hours' => 'float',
            'is_default' => 'boolean',
            'is_active' => 'boolean',
        ];
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function assignments(): HasMany
    {
        return $this->hasMany(UserTimePlan::class, 'time_plan_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'name' => $this->name,
            'description' => $this->description,
            'workdays' => array_values(array_map('intval', $this->workdays ?? [])),
            'duty_hours' => (float) $this->duty_hours,
            'clock_in_from' => substr((string) $this->clock_in_from, 0, 5),
            'clock_in_to' => substr((string) $this->clock_in_to, 0, 5),
            'clock_out_from' => substr((string) $this->clock_out_from, 0, 5),
            'clock_out_to' => substr((string) $this->clock_out_to, 0, 5),
            'late_after' => substr((string) $this->late_after, 0, 5),
            'early_out_before' => substr((string) $this->early_out_before, 0, 5),
            'is_default' => (bool) $this->is_default,
            'is_active' => (bool) $this->is_active,
            'assigned_staff_count' => $this->assignments()->count(),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
