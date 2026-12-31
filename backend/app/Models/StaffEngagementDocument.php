<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\MorphTo;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\URL;

class StaffEngagementDocument extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'attachable_type', 'attachable_id', 'path',
        'original_name', 'mime', 'size', 'uploaded_by',
    ];

    public function attachable(): MorphTo
    {
        return $this->morphTo();
    }

    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'path' => $this->path,
            'url' => URL::temporarySignedRoute('v1.engagement-document.preview', now()->addHours(2), [
                'document' => (int) $this->id,
                'business_id' => (int) $this->business_id,
            ]),
            'original_name' => $this->original_name,
            'mime' => $this->mime,
            'size' => (int) $this->size,
            'uploaded_by_name' => $this->uploader?->name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
