<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SupplierAccount extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'supplier_id', 'business_id', 'balance', 'credit_balance', 'last_ledger_id', 'drift_detected',
    ];

    protected function casts(): array
    {
        return ['balance' => 'float', 'credit_balance' => 'float', 'drift_detected' => 'boolean'];
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }
}