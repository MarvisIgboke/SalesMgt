<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class UserTimePlan extends Model
{
    use BelongsToBusiness;

    protected $fillable = ['business_id', 'user_id', 'time_plan_id', 'assigned_by'];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function plan(): BelongsTo
    {
        return $this->belongsTo(AttendanceTimePlan::class, 'time_plan_id');
    }
}
