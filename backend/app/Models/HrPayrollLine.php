<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class HrPayrollLine extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'hr_payroll_run_id', 'user_id', 'basic', 'working_days', 'days_present',
        'paid_leave_days', 'unpaid_leave_days', 'overtime_hours', 'overtime_rate',
        'overtime_amount', 'bonus', 'deductions', 'total_deductions', 'net', 'snapshot',
    ];

    protected function casts(): array
    {
        return [
            'basic' => 'float', 'days_present' => 'integer', 'paid_leave_days' => 'float',
            'unpaid_leave_days' => 'float', 'overtime_hours' => 'float', 'overtime_rate' => 'float',
            'overtime_amount' => 'float', 'bonus' => 'float', 'deductions' => 'array',
            'total_deductions' => 'float', 'net' => 'float', 'snapshot' => 'array',
        ];
    }

    public function run(): BelongsTo
    {
        return $this->belongsTo(HrPayrollRun::class, 'hr_payroll_run_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'run_id' => (int) $this->hr_payroll_run_id,
            'user_id' => (int) $this->user_id,
            'employee_name' => $this->user?->name,
            'position' => $this->user?->roles->first()?->name,
            'basic' => (float) $this->basic,
            'working_days' => (int) $this->working_days,
            'days_present' => (int) $this->days_present,
            'paid_leave_days' => (float) $this->paid_leave_days,
            'unpaid_leave_days' => (float) $this->unpaid_leave_days,
            'overtime_hours' => (float) $this->overtime_hours,
            'overtime_rate' => (float) $this->overtime_rate,
            'overtime_amount' => (float) $this->overtime_amount,
            'bonus' => (float) $this->bonus,
            'deductions' => $this->deductions ?? [],
            'total_deductions' => (float) $this->total_deductions,
            'net' => (float) $this->net,
        ];
    }
}
