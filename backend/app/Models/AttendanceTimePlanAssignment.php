<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AttendanceTimePlanAssignment extends Model
{
    use BelongsToBusiness;

    public $timestamps = false;

    protected $fillable = [
        'business_id', 'user_id', 'time_plan_id', 'previous_plan_id', 'assigned_by', 'note', 'created_at',
    ];

    protected function casts(): array
    {
        return ['created_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function plan(): BelongsTo
    {
        return $this->belongsTo(AttendanceTimePlan::class, 'time_plan_id');
    }

    public function previousPlan(): BelongsTo
    {
        return $this->belongsTo(AttendanceTimePlan::class, 'previous_plan_id');
    }

    public function assigner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'user_id' => (int) $this->user_id,
            'user_name' => $this->user?->name,
            'time_plan_id' => $this->time_plan_id === null ? null : (int) $this->time_plan_id,
            'time_plan_name' => $this->plan?->name ?? 'Default',
            'previous_plan_name' => $this->previousPlan?->name,
            'assigned_by_name' => $this->assigner?->name,
            'note' => $this->note,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
