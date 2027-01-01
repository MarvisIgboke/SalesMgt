<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/** Shared, memoized date-scoped data access for role-based personal EOD reports. */
final class StaffEodContext
{
    public readonly Carbon $from;

    public readonly Carbon $to;

    /** @var array<int, int> */
    public readonly array $branchIds;

    /** @var array<string, Collection<int, mixed>> */
    private array $cache = [];

    public function __construct(public readonly User $staff, string $date)
    {
        $this->from = Carbon::parse($date)->startOfDay();
        $this->to = Carbon::parse($date)->endOfDay();
        $this->branchIds = array_map('intval', $staff->branch_ids ?? []);
    }

    /**
     * @param class-string<\Illuminate\Database\Eloquent\Model> $model
     * @param callable(Builder<\Illuminate\Database\Eloquent\Model>): void $scope
     * @return Collection<int, \Illuminate\Database\Eloquent\Model>
     */
    public function day(string $key, string $model, callable $scope): Collection
    {
        if (! isset($this->cache[$key])) {
            /** @var Builder<\Illuminate\Database\Eloquent\Model> $query */
            $query = $model::query()->whereBetween('created_at', [$this->from, $this->to]);
            $scope($query);
            $this->cache[$key] = $query->orderBy('created_at')->get();
        }

        return $this->cache[$key];
    }

    /** @param Builder<\Illuminate\Database\Eloquent\Model> $query */
    public function branchScope(Builder $query, string $column = 'branch_id'): Builder
    {
        return $this->branchIds !== [] ? $query->whereIn($column, $this->branchIds) : $query;
    }

    /** @return array<int, int> */
    public function teamUserIds(): array
    {
        return $this->day('team_users', User::class, function ($query): void {
            $query->where('business_id', $this->staff->business_id)
                ->when($this->branchIds !== [], function ($inner): void {
                    $inner->where(function ($branches): void {
                        foreach ($this->branchIds as $branchId) {
                            $branches->orWhereJsonContains('branch_ids', $branchId);
                        }
                    });
                });
        })->pluck('id')->map(fn ($id) => (int) $id)->all();
    }

    public function time(mixed $value): string
    {
        return $value ? Carbon::parse($value)->format('H:i') : '—';
    }

    public function money(mixed $value): float
    {
        return round((float) $value, 2);
    }
}
