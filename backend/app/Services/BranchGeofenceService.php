<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Branch;
use App\Models\User;

class BranchGeofenceService
{
    public const DEFAULT_RADIUS_M = 500;

    public function configured(?Branch $branch): bool
    {
        return $branch !== null
            && $branch->latitude !== null
            && $branch->longitude !== null;
    }

    public function resolveBranch(User $user, ?int $branchId = null): ?Branch
    {
        if ($branchId !== null) {
            return Branch::query()->find($branchId);
        }

        $branchIds = $user->branch_ids ?? [];
        if ($branchIds !== []) {
            return Branch::query()->find((int) $branchIds[0]);
        }

        $tenantBranchId = \App\Support\TenantContext::branchId();

        return $tenantBranchId === null ? null : Branch::query()->find($tenantBranchId);
    }

    /**
     * Enforce the branch geofence for non-admin staff. Returns geofence audit
     * metadata when enforced, or null when the branch has no GPS configured or
     * the user is a Business Admin / Super Admin.
     *
     * @return array{branch: Branch, latitude: float, longitude: float, distance_m: float, radius_m: int, source: string}|null
     */
    public function verify(User $user, ?float $latitude, ?float $longitude, ?int $branchId = null): ?array
    {
        if ($user->hasRole('Business Admin') || $user->isSuperAdmin()) {
            return null;
        }

        $branch = $this->resolveBranch($user, $branchId);
        if (! $this->configured($branch)) {
            return null;
        }

        if ($latitude === null || $longitude === null) {
            throw new ApiException(
                'GPS_REQUIRED',
                'Auto-captured GPS location is required to perform this action at '.$branch->name.'.',
                403,
            );
        }

        $radius = max(1, (int) ($branch->allowed_radius_m ?? self::DEFAULT_RADIUS_M));
        $distance = $this->distanceMeters((float) $branch->latitude, (float) $branch->longitude, $latitude, $longitude);

        if ($distance > $radius) {
            throw new ApiException(
                'OUTSIDE_BRANCH_RADIUS',
                sprintf('You are %.0fm from %s. Allowed radius is %dm.', $distance, $branch->name, $radius),
                403,
            );
        }

        return [
            'branch' => $branch,
            'latitude' => $latitude,
            'longitude' => $longitude,
            'distance_m' => round($distance, 2),
            'radius_m' => $radius,
            'source' => 'auto',
        ];
    }

    public function distanceMeters(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $earthRadius = 6371000.0;
        $dLat = deg2rad($lat2 - $lat1);
        $dLng = deg2rad($lng2 - $lng1);
        $a = sin($dLat / 2) ** 2
            + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;
        $c = 2 * atan2(sqrt($a), sqrt(1 - $a));

        return $earthRadius * $c;
    }
}
