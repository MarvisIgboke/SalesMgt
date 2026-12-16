<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class JournalLine extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'journal_entry_id', 'account_id', 'debit', 'credit', 'description',
    ];

    protected function casts(): array
    {
        return ['debit' => 'float', 'credit' => 'float'];
    }

    public function entry(): BelongsTo
    {
        return $this->belongsTo(JournalEntry::class, 'journal_entry_id');
    }

    public function account(): BelongsTo
    {
        return $this->belongsTo(Account::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'journal_entry_id' => (int) $this->journal_entry_id,
            'account_id' => (int) $this->account_id,
            'account_code' => $this->account?->code,
            'account_name' => $this->account?->name,
            'account_type' => $this->account?->type,
            'debit' => (float) $this->debit,
            'credit' => (float) $this->credit,
            'description' => $this->description,
        ];
    }
}
