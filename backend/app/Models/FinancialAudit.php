<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class FinancialAudit extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'reference', 'title', 'categories', 'period_from', 'period_to',
        'auditor_id', 'status', 'summary', 'submitted_at', 'finalized_by', 'finalized_at',
        'cancel_reason', 'notes',
    ];

    protected function casts(): array
    {
        return [
            'period_from' => 'date',
            'period_to' => 'date',
            'categories' => 'array',
            'summary' => 'array',
            'submitted_at' => 'datetime',
            'finalized_at' => 'datetime',
        ];
    }

    public function auditor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'auditor_id');
    }

    public function finalizer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'finalized_by');
    }

    public function lines(): HasMany
    {
        return $this->hasMany(FinancialAuditLine::class);
    }

    public function present(bool $withLines = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'title' => $this->title,
            'categories' => $this->categories ?? [],
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'period_from' => $this->period_from?->toDateString(),
            'period_to' => $this->period_to?->toDateString(),
            'auditor_id' => $this->auditor_id === null ? null : (int) $this->auditor_id,
            'auditor_name' => $this->auditor?->name,
            'status' => $this->status,
            'summary' => $this->summary ?? [],
            'submitted_at' => $this->submitted_at?->toIso8601String(),
            'finalized_by' => $this->finalized_by === null ? null : (int) $this->finalized_by,
            'finalized_by_name' => $this->finalizer?->name,
            'finalized_at' => $this->finalized_at?->toIso8601String(),
            'notes' => $this->notes,
            'cancel_reason' => $this->cancel_reason,
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withLines) {
            $data['lines'] = $this->lines->map(fn (FinancialAuditLine $line) => $line->present())->values()->all();
        }

        return $data;
    }
}
