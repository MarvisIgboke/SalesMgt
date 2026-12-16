<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class HrProfile extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'user_id', 'employee_code', 'job_title', 'employment_type',
        'hire_date', 'date_of_birth', 'sex', 'marital_status', 'nationality',
        'address', 'city', 'state', 'postal_code', 'emergency_contact_name',
        'emergency_contact_phone', 'next_of_kin_name', 'next_of_kin_relationship', 'notes',
    ];

    protected function casts(): array
    {
        return ['hire_date' => 'date', 'date_of_birth' => 'date'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function documents(): HasMany
    {
        return $this->hasMany(HrDocument::class, 'user_id', 'user_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'user_id' => (int) $this->user_id,
            'name' => $this->user?->name,
            'email' => $this->user?->email,
            'phone' => $this->user?->phone,
            'avatar_url' => $this->user?->avatar_url,
            'position' => $this->user?->roles->first()?->name,
            'department_id' => $this->user?->department_id,
            'salary' => (float) ($this->user?->salary ?? 0),
            'is_active' => (bool) $this->user?->is_active,
            'employee_code' => $this->employee_code,
            'job_title' => $this->job_title,
            'employment_type' => $this->employment_type,
            'hire_date' => $this->hire_date?->toDateString(),
            'date_of_birth' => $this->date_of_birth?->toDateString(),
            'age' => $this->date_of_birth?->age,
            'sex' => $this->sex,
            'marital_status' => $this->marital_status,
            'nationality' => $this->nationality,
            'address' => $this->address,
            'city' => $this->city,
            'state' => $this->state,
            'postal_code' => $this->postal_code,
            'emergency_contact_name' => $this->emergency_contact_name,
            'emergency_contact_phone' => $this->emergency_contact_phone,
            'next_of_kin_name' => $this->next_of_kin_name,
            'next_of_kin_relationship' => $this->next_of_kin_relationship,
            'notes' => $this->notes,
        ];
    }
}
