<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ReportRun extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'report_type', 'reference', 'period_from', 'period_to',
        'revision', 'previous_run_id', 'status', 'payload', 'audit_hash', 'generated_by',
        'verified_by', 'submitted_by', 'acknowledged_by', 'rejected_by', 'verified_at',
        'submitted_at', 'acknowledged_at', 'rejected_at', 'notes',
    ];

    protected function casts(): array
    {
        return [
            'payload' => 'array',
            'period_from' => 'date',
            'period_to' => 'date',
            'revision' => 'integer',
            'verified_at' => 'datetime',
            'submitted_at' => 'datetime',
            'acknowledged_at' => 'datetime',
            'rejected_at' => 'datetime',
        ];
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function generator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'generated_by');
    }

    public function verifier(): BelongsTo
    {
        return $this->belongsTo(User::class, 'verified_by');
    }

    public function submitter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'submitted_by');
    }

    public function submissions(): HasMany
    {
        return $this->hasMany(ReportSubmission::class);
    }

    public function present(bool $withPayload = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'report_type' => $this->report_type,
            'report_name' => $this->payload['report_name'] ?? ucwords(str_replace('_', ' ', $this->report_type)),
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'branch_name' => $this->branch?->name ?? ($this->payload['branch_name'] ?? 'All branches'),
            'period_from' => $this->period_from?->toDateString(),
            'period_to' => $this->period_to?->toDateString(),
            'revision' => (int) $this->revision,
            'status' => $this->status,
            'audit_hash' => $this->audit_hash,
            'generated_by_name' => $this->generator?->name,
            'generated_by_position' => $this->generator?->roles->first()?->name,
            'verified_by_name' => $this->verifier?->name,
            'submitted_at' => $this->submitted_at?->toIso8601String(),
            'acknowledged_at' => $this->acknowledged_at?->toIso8601String(),
            'notes' => $this->notes,
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withPayload) {
            $data['payload'] = $this->payload ?? [];
            $data['submissions'] = $this->submissions()->with('recipient')->get()->map(
                fn (ReportSubmission $submission) => $submission->present(),
            )->all();
        }

        return $data;
    }
}
