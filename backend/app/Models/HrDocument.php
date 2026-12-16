<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class HrDocument extends Model
{
    use BelongsToBusiness;

    protected $fillable = ['business_id', 'user_id', 'name', 'type', 'path', 'uploaded_by'];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'user_id' => (int) $this->user_id,
            'name' => $this->name,
            'type' => $this->type,
            'path' => $this->path,
            'uploaded_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
