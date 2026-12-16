<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class HrPayrollRun extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'month', 'reference', 'status', 'generated_by', 'verified_by',
        'approved_by', 'total_gross', 'total_deductions', 'total_net', 'notes',
    ];

    protected function casts(): array
    {
        return ['month' => 'date', 'total_gross' => 'float', 'total_deductions' => 'float', 'total_net' => 'float'];
    }

    public function lines(): HasMany
    {
        return $this->hasMany(HrPayrollLine::class);
    }

    public function generator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'generated_by');
    }

    public function present(bool $withLines = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'month' => $this->month?->toDateString(),
            'status' => $this->status,
            'generated_by_name' => $this->generator?->name,
            'total_gross' => (float) $this->total_gross,
            'total_deductions' => (float) $this->total_deductions,
            'total_net' => (float) $this->total_net,
            'notes' => $this->notes,
            'staff_count' => $this->lines()->count(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withLines) {
            $data['lines'] = $this->lines()->with('user')->get()->map(fn (HrPayrollLine $line) => $line->present())->all();
        }

        return $data;
    }
}
