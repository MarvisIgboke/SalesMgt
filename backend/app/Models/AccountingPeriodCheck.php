<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AccountingPeriodCheck extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'period', 'code', 'title', 'description', 'is_mandatory',
        'status', 'completed_by', 'completed_at', 'notes',
    ];

    protected function casts(): array
    {
        return ['period' => 'date', 'is_mandatory' => 'boolean', 'completed_at' => 'datetime'];
    }

    public function completer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'completed_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'code' => $this->code,
            'title' => $this->title,
            'description' => $this->description,
            'is_mandatory' => (bool) $this->is_mandatory,
            'status' => $this->status,
            'completed_by_name' => $this->completer?->name,
            'completed_at' => $this->completed_at?->toIso8601String(),
            'notes' => $this->notes,
        ];
    }
}
