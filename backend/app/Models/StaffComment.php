<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphMany;

class StaffComment extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'staff_id', 'type', 'title', 'body', 'status',
        'read_at', 'read_by',
        'response', 'responded_by', 'responded_at',
    ];

    protected function casts(): array
    {
        return ['responded_at' => 'datetime', 'read_at' => 'datetime'];
    }

    public function staff(): BelongsTo
    {
        return $this->belongsTo(User::class, 'staff_id');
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
            'staff_id' => (int) $this->staff_id,
            'staff_name' => $this->staff?->name,
            'type' => $this->type,
            'title' => $this->title,
            'body' => $this->body,
            'status' => $this->status,
            'read_at' => $this->read_at?->toIso8601String(),
            'response' => $this->response,
            'responded_at' => $this->responded_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
