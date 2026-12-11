<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class IncomeApproval extends Model
{
    protected $fillable = ['income_id', 'approver_id', 'decision', 'notes'];

    public function income(): BelongsTo
    {
        return $this->belongsTo(Income::class);
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approver_id');
    }
}
