<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class FinancialAuditLine extends Model
{
    protected $fillable = [
        'financial_audit_id', 'source_type', 'source_id', 'direction', 'sale_id', 'payment_id',
        'sale_reference', 'sale_date', 'description', 'counterparty', 'customer_name',
        'sales_rep', 'branch', 'amount', 'payment_method', 'sale_status',
        'payment_status', 'review_status', 'bank_reference', 'bank_statement_date',
        'bank_amount', 'bank_variance', 'comment', 'evidence_path', 'reviewed_by', 'reviewed_at',
        'seen_at', 'seen_by',
    ];

    protected function casts(): array
    {
        return [
            'sale_date' => 'date',
            'bank_statement_date' => 'date',
            'amount' => 'float',
            'bank_amount' => 'float',
            'bank_variance' => 'float',
            'reviewed_at' => 'datetime',
            'seen_at' => 'datetime',
        ];
    }

    public function audit(): BelongsTo
    {
        return $this->belongsTo(FinancialAudit::class);
    }

    public function reviews(): HasMany
    {
        return $this->hasMany(FinancialAuditReview::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'source_type' => $this->source_type ?? 'sale_payment',
            'source_id' => $this->source_id === null ? null : (int) $this->source_id,
            'direction' => $this->direction,
            'sale_id' => $this->sale_id === null ? null : (int) $this->sale_id,
            'payment_id' => $this->payment_id === null ? null : (int) $this->payment_id,
            'sale_reference' => $this->sale_reference,
            'sale_date' => $this->sale_date?->toDateString(),
            'description' => $this->description,
            'counterparty' => $this->counterparty ?? $this->customer_name,
            'customer_name' => $this->customer_name,
            'sales_rep' => $this->sales_rep,
            'branch' => $this->branch,
            'amount' => (float) $this->amount,
            'payment_method' => $this->payment_method,
            'sale_status' => $this->sale_status,
            'payment_status' => $this->payment_status,
            'review_status' => $this->review_status,
            'bank_reference' => $this->bank_reference,
            'bank_statement_date' => $this->bank_statement_date?->toDateString(),
            'bank_amount' => $this->bank_amount === null ? null : (float) $this->bank_amount,
            'bank_variance' => $this->bank_variance === null
                ? ($this->bank_amount === null ? null : round((float) $this->bank_amount - (float) $this->amount, 2))
                : (float) $this->bank_variance,
            'comment' => $this->comment,
            'evidence_path' => $this->evidence_path,
            'reviewed_by' => $this->reviewed_by === null ? null : (int) $this->reviewed_by,
            'reviewed_at' => $this->reviewed_at?->toIso8601String(),
            'seen_at' => $this->seen_at?->toIso8601String(),
            'seen_by' => $this->seen_by === null ? null : (int) $this->seen_by,
        ];
    }
}
