<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class JournalEntry extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'reference', 'entry_date', 'description',
        'source_type', 'source_id', 'status', 'reversal_of', 'created_by',
    ];

    protected function casts(): array
    {
        return ['entry_date' => 'date'];
    }

    public function lines(): HasMany
    {
        return $this->hasMany(JournalLine::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function present(bool $withLines = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'entry_date' => $this->entry_date?->toDateString(),
            'description' => $this->description,
            'source_type' => $this->source_type,
            'source_id' => $this->source_id === null ? null : (int) $this->source_id,
            'status' => $this->status,
            'reversal_of' => $this->reversal_of === null ? null : (int) $this->reversal_of,
            'created_by_name' => $this->creator?->name,
            'total_debit' => round((float) $this->lines()->sum('debit'), 2),
            'total_credit' => round((float) $this->lines()->sum('credit'), 2),
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withLines) {
            $data['lines'] = $this->lines()->with('account')->get()->map(fn (JournalLine $line) => $line->present())->all();
        }

        return $data;
    }
}
