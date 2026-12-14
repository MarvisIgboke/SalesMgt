<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CustomerSessionReport extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'customer_session_id', 'report_no', 'revision',
        'period_from', 'period_to', 'total_transactions', 'total_sales', 'total_credit',
        'total_payments', 'net_position', 'opening_balance', 'closing_balance',
        'snapshot', 'generated_by', 'generated_at',
    ];

    protected function casts(): array
    {
        return [
            'revision' => 'integer',
            'total_transactions' => 'integer',
            'total_sales' => 'float',
            'total_credit' => 'float',
            'total_payments' => 'float',
            'net_position' => 'float',
            'opening_balance' => 'float',
            'closing_balance' => 'float',
            'snapshot' => 'array',
            'period_from' => 'datetime',
            'period_to' => 'datetime',
            'generated_at' => 'datetime',
        ];
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(CustomerSession::class, 'customer_session_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'report_no' => $this->report_no,
            'revision' => (int) $this->revision,
            'customer_session_id' => (int) $this->customer_session_id,
            'period_from' => $this->period_from?->toIso8601String(),
            'period_to' => $this->period_to?->toIso8601String(),
            'total_transactions' => (int) $this->total_transactions,
            'total_sales' => (float) $this->total_sales,
            'total_credit' => (float) $this->total_credit,
            'total_payments' => (float) $this->total_payments,
            'net_position' => (float) $this->net_position,
            'opening_balance' => (float) $this->opening_balance,
            'closing_balance' => (float) $this->closing_balance,
            'generated_at' => $this->generated_at?->toIso8601String(),
            'snapshot' => $this->snapshot ?? [],
        ];
    }
}
