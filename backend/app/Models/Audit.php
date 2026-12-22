<?php

namespace App\Models;

use App\Services\VaultService;
use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Audit extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'vault', 'reference', 'auditor_id', 'audit_date', 'status',
        'system_snapshot_at', 'general_findings', 'recommendations', 'summary',
        'submitted_at', 'executed_by', 'executed_at', 'cancel_reason',
    ];

    protected function casts(): array
    {
        return [
            'audit_date' => 'date',
            'system_snapshot_at' => 'datetime',
            'summary' => 'array',
            'submitted_at' => 'datetime',
            'executed_at' => 'datetime',
        ];
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function auditor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'auditor_id');
    }

    public function executor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'executed_by');
    }

    public function lines(): HasMany
    {
        return $this->hasMany(AuditLine::class);
    }

    public function executions(): HasMany
    {
        return $this->hasMany(AuditExecution::class);
    }

    public function present(bool $withLines = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'branch_name' => $this->branch?->name,
            'vault' => $this->vault,
            'vault_label' => $this->vault !== null ? (VaultService::VAULTS[$this->vault]['label'] ?? $this->vault) : null,
            'auditor_id' => $this->auditor_id === null ? null : (int) $this->auditor_id,
            'auditor_name' => $this->auditor?->name,
            'audit_date' => $this->audit_date?->toDateString(),
            'status' => $this->status,
            'general_findings' => $this->general_findings,
            'recommendations' => $this->recommendations,
            'summary' => $this->summary ?? [],
            'system_snapshot_at' => $this->system_snapshot_at?->toIso8601String(),
            'submitted_at' => $this->submitted_at?->toIso8601String(),
            'executed_by' => $this->executed_by === null ? null : (int) $this->executed_by,
            'executed_by_name' => $this->executor?->name,
            'executed_at' => $this->executed_at?->toIso8601String(),
            'cancel_reason' => $this->cancel_reason,
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withLines) {
            $data['lines'] = $this->lines->map(fn (AuditLine $line) => $line->present())->values()->all();
            $data['executions'] = $this->executions->map(fn (AuditExecution $execution) => $execution->present())->values()->all();
        }

        return $data;
    }
}
