<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class HrAttendance extends Model
{
    use BelongsToBusiness;

    protected $table = 'hr_attendance';

    protected $fillable = [
        'business_id', 'user_id', 'date', 'check_in', 'check_out', 'hours', 'is_late', 'note', 'recorded_by',
        'check_in_lat', 'check_in_lng', 'check_out_lat', 'check_out_lng', 'check_in_photo', 'check_out_photo',
        'gps_source', 'gps_distance_m', 'branch_id', 'time_plan_id', 'time_plan_name', 'expected_hours',
        'hours_variance', 'is_early_out', 'late_minutes', 'early_out_minutes',
    ];

    protected function casts(): array
    {
        return [
            'date' => 'date', 'check_in' => 'datetime', 'check_out' => 'datetime',
            'hours' => 'float', 'is_late' => 'boolean', 'gps_distance_m' => 'float',
            'expected_hours' => 'float', 'hours_variance' => 'float',
            'is_early_out' => 'boolean', 'late_minutes' => 'integer', 'early_out_minutes' => 'integer',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'user_id' => (int) $this->user_id,
            'user_name' => $this->user?->name,
            'date' => $this->date?->toDateString(),
            'check_in' => $this->check_in?->toIso8601String(),
            'check_out' => $this->check_out?->toIso8601String(),
            'hours' => (float) $this->hours,
            'is_late' => (bool) $this->is_late,
            'is_early_out' => (bool) $this->is_early_out,
            'late_minutes' => (int) $this->late_minutes,
            'early_out_minutes' => (int) $this->early_out_minutes,
            'time_plan_id' => $this->time_plan_id === null ? null : (int) $this->time_plan_id,
            'time_plan_name' => $this->time_plan_name,
            'expected_hours' => $this->expected_hours === null ? null : (float) $this->expected_hours,
            'hours_variance' => $this->hours_variance === null ? null : (float) $this->hours_variance,
            'note' => $this->note,
            'check_in_location' => $this->check_in_lat !== null && $this->check_in_lng !== null
                ? ['lat' => (float) $this->check_in_lat, 'lng' => (float) $this->check_in_lng]
                : null,
            'check_out_location' => $this->check_out_lat !== null && $this->check_out_lng !== null
                ? ['lat' => (float) $this->check_out_lat, 'lng' => (float) $this->check_out_lng]
                : null,
            'check_in_photo' => $this->check_in_photo,
            'check_out_photo' => $this->check_out_photo,
            'recorded_by' => $this->recorded_by === null ? null : (int) $this->recorded_by,
        ];
    }
}
