<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StaffDocument extends Model
{
    use BelongsToBusiness;

    protected $table = 'staff_documents';

    protected $fillable = [
        'business_id', 'staff_id', 'title', 'path', 'original_name', 'mime', 'uploaded_by',
    ];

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
            'original_name' => $this->original_name,
            'mime' => $this->mime,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
