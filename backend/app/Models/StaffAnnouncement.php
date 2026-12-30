<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphMany;

class StaffAnnouncement extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'title', 'body', 'audience', 'branch_id', 'department_id',
        'created_by', 'published_at',
    ];

    protected function casts(): array
    {
        return ['published_at' => 'datetime'];
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function documents(): MorphMany
    {
        return $this->morphMany(StaffEngagementDocument::class, 'attachable');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'documents' => $this->documents->map(fn (StaffEngagementDocument $d) => $d->present())->all(),
            'title' => $this->title,
            'body' => $this->body,
            'audience' => $this->audience,
            'branch_name' => $this->branch?->name,
            'department_name' => $this->department?->name,
            'published_at' => $this->published_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
