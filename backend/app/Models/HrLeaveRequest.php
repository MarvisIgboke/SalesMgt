<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphMany;

class HrLeaveRequest extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'user_id', 'hr_leave_type_id', 'from_date', 'to_date', 'days',
        'allowance_amount', 'reason', 'status', 'approved_by', 'decided_at', 'decision_note',
    ];

    protected function casts(): array
    {
        return ['from_date' => 'date', 'to_date' => 'date', 'days' => 'float', 'allowance_amount' => 'float', 'decided_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function type(): BelongsTo
    {
        return $this->belongsTo(HrLeaveType::class, 'hr_leave_type_id');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function documents(): MorphMany
    {
        return $this->morphMany(StaffEngagementDocument::class, 'attachable');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'user_id' => (int) $this->user_id,
            'user_name' => $this->user?->name,
            'leave_type_id' => (int) $this->hr_leave_type_id,
            'leave_type' => $this->type?->name,
            'is_paid' => (bool) $this->type?->is_paid,
            'from_date' => $this->from_date?->toDateString(),
            'to_date' => $this->to_date?->toDateString(),
            'days' => (float) $this->days,
            'allowance_amount' => $this->allowance_amount === null ? null : (float) $this->allowance_amount,
            'reason' => $this->reason,
            'documents' => $this->documents->map(fn (StaffEngagementDocument $d) => $d->present())->all(),
            'status' => $this->status,
            'approved_by_name' => $this->approver?->name,
            'decided_at' => $this->decided_at?->toIso8601String(),
            'decision_note' => $this->decision_note,
        ];
    }
}
