<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class FinancialAuditLine extends Model
{
    protected $fillable = [
        'financial_audit_id', 'sale_id', 'payment_id', 'sale_reference', 'sale_date',
        'customer_name', 'sales_rep', 'branch', 'amount', 'payment_method', 'sale_status',
        'payment_status', 'review_status', 'bank_reference', 'bank_statement_date',
        'bank_amount', 'comment', 'evidence_path', 'reviewed_by', 'reviewed_at',
    ];

    protected function casts(): array
    {
        return [
            'sale_date' => 'date',
            'bank_statement_date' => 'date',
            'amount' => 'float',
            'bank_amount' => 'float',
            'reviewed_at' => 'datetime',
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
            'sale_id' => $this->sale_id === null ? null : (int) $this->sale_id,
            'payment_id' => $this->payment_id === null ? null : (int) $this->payment_id,
            'sale_reference' => $this->sale_reference,
            'sale_date' => $this->sale_date?->toDateString(),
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
            'bank_variance' => $this->bank_amount === null
                ? null
                : round((float) $this->bank_amount - (float) $this->amount, 2),
            'comment' => $this->comment,
            'evidence_path' => $this->evidence_path,
            'reviewed_by' => $this->reviewed_by === null ? null : (int) $this->reviewed_by,
            'reviewed_at' => $this->reviewed_at?->toIso8601String(),
        ];
    }
}
