<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AccountingEntry extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'entry_date', 'direction', 'account_type',
        'category', 'reference', 'amount', 'source_type', 'source_id', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'entry_date' => 'date',
            'amount' => 'float',
        ];
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'entry_date' => $this->entry_date?->toDateString(),
            'direction' => $this->direction,
            'account_type' => $this->account_type,
            'category' => $this->category,
            'reference' => $this->reference,
            'amount' => (float) $this->amount,
            'source_type' => $this->source_type,
            'source_id' => (int) $this->source_id,
            'created_by_name' => $this->creator?->name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
