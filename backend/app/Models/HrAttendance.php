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
        'gps_source', 'gps_distance_m', 'branch_id',
    ];

    protected function casts(): array
    {
        return [
            'date' => 'date', 'check_in' => 'datetime', 'check_out' => 'datetime',
            'hours' => 'float', 'is_late' => 'boolean', 'gps_distance_m' => 'float',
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
