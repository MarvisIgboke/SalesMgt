<?php

namespace App\Support;

use Illuminate\Database\Eloquent\Builder as EloquentBuilder;
use Illuminate\Database\Query\Builder as QueryBuilder;

final class TenantContext
{
    private static ?int $businessId = null;

    private static ?int $branchId = null;

    public static function setBusinessId(?int $businessId): void
    {
        self::$businessId = $businessId;
    }

    public static function setBranchId(?int $branchId): void
    {
        self::$branchId = $branchId;
    }

    public static function businessId(): ?int
    {
        return self::$businessId;
    }

    public static function branchId(): ?int
    {
        return self::$branchId;
    }

    public static function hasBusiness(): bool
    {
        return self::$businessId !== null;
    }

    public static function hasBranch(): bool
    {
        return self::$branchId !== null;
    }

    /** Restrict a query to the active branch; no-op in "All branches" mode. */
    public static function scopeToBranch(EloquentBuilder|QueryBuilder $query, string $column = 'branch_id'): void
    {
        if (self::hasBranch()) {
            $query->where($column, self::branchId());
        }
    }

    /** Restrict a query to the active branch plus business-wide (NULL branch) rows. */
    public static function scopeToBranchOrShared(EloquentBuilder|QueryBuilder $query, string $column = 'branch_id'): void
    {
        if (self::hasBranch()) {
            $query->where(fn ($q) => $q->where($column, self::branchId())->orWhereNull($column));
        }
    }

    /** Restrict a users query to staff assigned to the active branch (users.branch_ids JSON). */
    public static function scopeUsersToBranch(EloquentBuilder|QueryBuilder $query): void
    {
        if (self::hasBranch()) {
            $query->whereJsonContains('branch_ids', self::branchId());
        }
    }

    public static function reset(): void
    {
        self::$businessId = null;
        self::$branchId = null;
    }
}