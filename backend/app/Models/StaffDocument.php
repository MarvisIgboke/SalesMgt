<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\URL;

class StaffDocument extends Model
{
    use BelongsToBusiness;

    protected $table = 'staff_documents';

    protected $fillable = [
        'business_id', 'staff_id', 'title', 'path', 'original_name', 'mime', 'size', 'uploaded_by',
    ];

    protected function casts(): array
    {
        return ['size' => 'integer'];
    }

    public function staff(): BelongsTo
    {
        return $this->belongsTo(User::class, 'staff_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'staff_id' => (int) $this->staff_id,
            'title' => $this->title,
            'path' => $this->path,
            'url' => URL::temporarySignedRoute('v1.staff-document.preview', now()->addHours(2), [
                'document' => (int) $this->id,
                'business_id' => (int) $this->business_id,
            ]),
            'original_name' => $this->original_name,
            'mime' => $this->mime,
            'size' => $this->size === null ? null : (int) $this->size,
            'staff_name' => $this->staff?->name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
