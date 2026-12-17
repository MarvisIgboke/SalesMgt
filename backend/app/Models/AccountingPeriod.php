<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AccountingPeriod extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'period', 'status', 'closed_by', 'closed_at', 'notes', 'snapshot',
    ];

    protected function casts(): array
    {
        return ['period' => 'date', 'closed_at' => 'datetime', 'snapshot' => 'array'];
    }

    public function closer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'closed_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'period' => $this->period?->toDateString(),
            'label' => $this->period?->format('F Y'),
            'status' => $this->status,
            'closed_by_name' => $this->closer?->name,
            'closed_at' => $this->closed_at?->toIso8601String(),
            'notes' => $this->notes,
            'snapshot' => $this->snapshot,
        ];
    }
}
