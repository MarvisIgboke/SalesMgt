<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FinancialAuditReview extends Model
{
    protected $fillable = ['financial_audit_line_id', 'actor_id', 'previous_status', 'new_status', 'comment'];

    public function line(): BelongsTo
    {
        return $this->belongsTo(FinancialAuditLine::class, 'financial_audit_line_id');
    }
}
