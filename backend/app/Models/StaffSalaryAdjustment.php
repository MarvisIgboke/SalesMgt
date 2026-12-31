<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StaffSalaryAdjustment extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'user_id', 'month', 'type', 'label', 'amount', 'note', 'created_by',
    ];

    protected function casts(): array
    {
        return ['month' => 'date', 'amount' => 'float'];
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
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
