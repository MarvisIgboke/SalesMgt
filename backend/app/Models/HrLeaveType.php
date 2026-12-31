<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class HrLeaveType extends Model
{
    use BelongsToBusiness;

    protected $fillable = ['business_id', 'name', 'code', 'annual_days', 'allowance_amount', 'is_paid', 'is_active'];

    protected function casts(): array
    {
        return ['annual_days' => 'float', 'allowance_amount' => 'float', 'is_paid' => 'boolean', 'is_active' => 'boolean'];
    }

    public function requests(): HasMany
    {
        return $this->hasMany(HrLeaveRequest::class, 'hr_leave_type_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'name' => $this->name,
            'code' => $this->code,
            'annual_days' => (float) $this->annual_days,
            'allowance_amount' => (float) $this->allowance_amount,
            'is_paid' => (bool) $this->is_paid,
            'is_active' => (bool) $this->is_active,
            'requests_count' => array_key_exists('requests_count', $this->attributes) ? (int) $this->requests_count : null,
        ];
    }
}
