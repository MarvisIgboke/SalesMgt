<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FinancialAuditVariance extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'financial_audit_id', 'financial_audit_line_id',
        'category', 'reference', 'description', 'direction', 'system_amount',
        'bank_amount', 'variance', 'review_status', 'transaction_date', 'comment', 'posted_by',
    ];

    protected function casts(): array
    {
        return [
            'system_amount' => 'float',
            'bank_amount' => 'float',
            'variance' => 'float',
            'transaction_date' => 'date',
        ];
    }

    public function audit(): BelongsTo
    {
        return $this->belongsTo(FinancialAudit::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'financial_audit_id' => (int) $this->financial_audit_id,
            'audit_reference' => $this->audit?->reference,
            'financial_audit_line_id' => $this->financial_audit_line_id === null ? null : (int) $this->financial_audit_line_id,
            'category' => $this->category,
            'reference' => $this->reference,
            'description' => $this->description,
            'direction' => $this->direction,
            'system_amount' => (float) $this->system_amount,
            'bank_amount' => $this->bank_amount === null ? null : (float) $this->bank_amount,
            'variance' => (float) $this->variance,
            'review_status' => $this->review_status,
            'transaction_date' => $this->transaction_date?->toDateString(),
            'comment' => $this->comment,
            'posted_by' => $this->posted_by === null ? null : (int) $this->posted_by,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
