<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StaffBankInstruction extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'hr_payroll_run_id', 'reference', 'month',
        'generated_by', 'row_count', 'exception_count', 'total_payable', 'payload',
    ];

    protected function casts(): array
    {
        return [
            'row_count' => 'integer',
            'exception_count' => 'integer',
            'total_payable' => 'float',
            'payload' => 'array',
        ];
    }

    public function payrollRun(): BelongsTo
    {
        return $this->belongsTo(HrPayrollRun::class);
    }

    public function generator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'generated_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'month' => $this->month,
            'payroll_run_id' => $this->hr_payroll_run_id === null ? null : (int) $this->hr_payroll_run_id,
            'generated_by_name' => $this->generator?->name,
            'row_count' => (int) $this->row_count,
            'exception_count' => (int) $this->exception_count,
            'total_payable' => (float) $this->total_payable,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
