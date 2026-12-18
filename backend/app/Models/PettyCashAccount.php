<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PettyCashAccount extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'code', 'name', 'custodian_id',
        'opening_balance', 'float_limit', 'status',
    ];

    protected function casts(): array
    {
        return ['opening_balance' => 'float', 'float_limit' => 'float'];
    }

    public function custodian(): BelongsTo
    {
        return $this->belongsTo(User::class, 'custodian_id');
    }

    public function transactions(): HasMany
    {
        return $this->hasMany(PettyCashTransaction::class);
    }

    public function reconciliations(): HasMany
    {
        return $this->hasMany(PettyCashReconciliation::class);
    }

    public function balance(): float
    {
        $topups = (float) $this->transactions()->where('type', 'topup')->sum('amount');
        $spend = (float) $this->transactions()->where('type', 'disbursement')->sum('amount');

        return round((float) $this->opening_balance + $topups - $spend, 2);
    }

    public function present(bool $withBalance = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'code' => $this->code,
            'name' => $this->name,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'custodian_id' => $this->custodian_id === null ? null : (int) $this->custodian_id,
            'custodian_name' => $this->custodian?->name,
            'opening_balance' => round((float) $this->opening_balance, 2),
            'float_limit' => $this->float_limit === null ? null : round((float) $this->float_limit, 2),
            'status' => $this->status,
        ];

        if ($withBalance) {
            $data['balance'] = $this->balance();
        }

        return $data;
    }
}
