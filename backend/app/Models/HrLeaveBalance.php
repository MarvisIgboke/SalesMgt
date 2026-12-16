<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class HrLeaveBalance extends Model
{
    use BelongsToBusiness;

    protected $fillable = ['business_id', 'user_id', 'hr_leave_type_id', 'year', 'opening', 'used'];

    protected function casts(): array
    {
        return ['opening' => 'float', 'used' => 'float'];
    }

    public function type(): BelongsTo
    {
        return $this->belongsTo(HrLeaveType::class, 'hr_leave_type_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'user_id' => (int) $this->user_id,
            'leave_type_id' => (int) $this->hr_leave_type_id,
            'leave_type' => $this->type?->name,
            'code' => $this->type?->code,
            'year' => (int) $this->year,
            'opening' => (float) $this->opening,
            'used' => (float) $this->used,
            'remaining' => round((float) $this->opening - (float) $this->used, 1),
        ];
    }
}
