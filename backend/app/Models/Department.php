<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Department extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id',
        'branch_ids',
        'name',
        'code',
        'description',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'branch_ids' => 'array',
        ];
    }

    public function business(): BelongsTo
    {
        return $this->belongsTo(Business::class);
    }

    public function staff(): HasMany
    {
        return $this->hasMany(User::class);
    }

    public function products(): HasMany
    {
        return $this->hasMany(Product::class);
    }

    public function toApi(bool $withCounts = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'branch_ids' => array_values(array_map('intval', $this->branch_ids ?? [])),
            'name' => $this->name,
            'code' => $this->code ?? '',
            'description' => $this->description,
            'is_active' => (bool) $this->is_active,
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];

        if ($withCounts) {
            $staff = $this->staff()
                ->whereDoesntHave('roles', fn ($query) => $query->where('name', 'Super Admin'))
                ->orderBy('name')
                ->get(['id', 'name', 'email', 'is_active']);

            $data['staff_count'] = $staff->count();
            $data['staff_members'] = $staff->map(fn (User $user) => [
                'id' => (int) $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'is_active' => (bool) $user->is_active,
            ])->values()->all();
            $data['products_count'] = (int) $this->products()->count();
        }

        return $data;
    }
}