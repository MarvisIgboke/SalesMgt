<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BankStatementLine extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'bank_account_id', 'statement_date', 'description', 'reference',
        'amount', 'status', 'journal_line_id', 'reconciliation_id', 'created_by',
    ];

    protected function casts(): array
    {
        return ['statement_date' => 'date', 'amount' => 'float'];
    }

    public function bankAccount(): BelongsTo
    {
        return $this->belongsTo(BankAccount::class, 'bank_account_id');
    }

    public function journalLine(): BelongsTo
    {
        return $this->belongsTo(JournalLine::class, 'journal_line_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'account_id' => (int) $this->bank_account_id,
            'account_code' => $this->bankAccount?->code,
            'date' => $this->statement_date?->toDateString(),
            'description' => $this->description,
            'reference' => $this->reference,
            'amount' => round((float) $this->amount, 2),
            'status' => $this->status,
            'journal_line_id' => $this->journal_line_id === null ? null : (int) $this->journal_line_id,
            'matched_reference' => $this->journalLine?->entry?->reference,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
