<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;

class HrLeaveType extends Model
{
    use BelongsToBusiness;

    protected $fillable = ['business_id', 'name', 'code', 'annual_days', 'is_paid', 'is_active'];

    protected function casts(): array
    {
        return ['annual_days' => 'float', 'is_paid' => 'boolean', 'is_active' => 'boolean'];
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'name' => $this->name,
            'code' => $this->code,
            'annual_days' => (float) $this->annual_days,
            'is_paid' => (bool) $this->is_paid,
            'is_active' => (bool) $this->is_active,
        ];
    }
}
