<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphMany;

class StaffTask extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'staff_id', 'title', 'description', 'due_date', 'status',
        'report', 'submitted_at', 'review_notes', 'reviewed_by', 'reviewed_at', 'created_by',
    ];

    protected function casts(): array
    {
        return ['due_date' => 'date', 'submitted_at' => 'datetime', 'reviewed_at' => 'datetime'];
    }

    public function staff(): BelongsTo
    {
        return $this->belongsTo(User::class, 'staff_id');
    }

    public function evidences(): HasMany
    {
        return $this->hasMany(StaffTaskEvidence::class);
    }

    public function documents(): MorphMany
    {
        return $this->morphMany(StaffEngagementDocument::class, 'attachable');
    }

    public function present(bool $withEvidences = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'documents' => $this->documents->map(fn (StaffEngagementDocument $d) => $d->present())->all(),
            'staff_id' => (int) $this->staff_id,
            'staff_name' => $this->staff?->name,
            'title' => $this->title,
            'description' => $this->description,
            'due_date' => $this->due_date?->toDateString(),
            'status' => $this->status,
            'report' => $this->report,
            'review_notes' => $this->review_notes,
            'submitted_at' => $this->submitted_at?->toIso8601String(),
            'reviewed_at' => $this->reviewed_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
        if ($withEvidences) {
            $data['evidences'] = $this->evidences->map(fn (StaffTaskEvidence $e) => $e->present())->all();
        }

        return $data;
    }
}
