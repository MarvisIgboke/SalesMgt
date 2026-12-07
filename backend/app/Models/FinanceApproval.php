<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FinanceApproval extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'subject_type', 'subject_id', 'kind', 'status',
        'requested_by', 'approver_id', 'reason', 'notes', 'old_values', 'new_values', 'decided_at',
    ];

    protected function casts(): array
    {
        return [
            'old_values' => 'array',
            'new_values' => 'array',
            'decided_at' => 'datetime',
        ];
    }

    public function requester(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approver_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'business_id' => (int) $this->business_id,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'subject_type' => $this->subject_type,
            'subject_id' => (int) $this->subject_id,
            'kind' => $this->kind,
            'status' => $this->status,
            'reason' => $this->reason,
            'notes' => $this->notes,
            'old_values' => $this->old_values ?? [],
            'new_values' => $this->new_values ?? [],
            'requested_by' => $this->requested_by === null ? null : (int) $this->requested_by,
            'requested_by_name' => $this->requester?->name,
            'approver_id' => $this->approver_id === null ? null : (int) $this->approver_id,
            'approver_name' => $this->approver?->name,
            'created_at' => $this->created_at?->toIso8601String(),
            'decided_at' => $this->decided_at?->toIso8601String(),
        ];
    }
}
