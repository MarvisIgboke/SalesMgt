<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DepreciationRun extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'period', 'total_amount', 'asset_count', 'status', 'created_by',
    ];

    protected function casts(): array
    {
        return ['period' => 'date', 'total_amount' => 'float'];
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'period' => $this->period?->toDateString(),
            'total_amount' => round((float) $this->total_amount, 2),
            'asset_count' => (int) $this->asset_count,
            'status' => $this->status,
            'created_by_name' => $this->creator?->name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
