<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StaffSalaryAdjustment extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'user_id', 'month', 'type', 'label', 'amount', 'note', 'status',
        'approved_by', 'approved_at', 'source_type', 'source_id', 'created_by',
    ];

    protected function casts(): array
    {
        return ['month' => 'date', 'amount' => 'float', 'approved_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'user_id' => (int) $this->user_id,
            'user_name' => $this->user?->name,
            'month' => $this->month?->toDateString(),
            'type' => $this->type,
            'label' => $this->label,
            'amount' => (float) $this->amount,
            'note' => $this->note,
            'status' => $this->status ?? 'approved',
            'approved_at' => $this->approved_at?->toIso8601String(),
            'source_type' => $this->source_type,
            'source_id' => $this->source_id ? (int) $this->source_id : null,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
