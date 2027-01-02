<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Account;
use App\Models\AuditLog;
use App\Models\DepreciationRun;
use App\Models\FixedAsset;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class FixedAssetService
{
    public function __construct(private readonly JournalService $journal)
    {
    }

    public function assets(): array
    {
        $query = FixedAsset::query();
        TenantContext::scopeToBranch($query);

        return $query
            ->with(['chartAccount', 'accumulatedAccount'])
            ->orderBy('asset_code')
            ->get()
            ->map(fn (FixedAsset $asset) => $asset->present())
            ->all();
    }

    public function create(User $user, array $data): FixedAsset
    {
        $cost = round((float) $data['cost'], 2);
        $residual = round((float) ($data['residual_value'] ?? 0), 2);
        if ($cost <= 0 || $residual >= $cost) {
            throw new ApiException('INVALID_ASSET_VALUES', 'Cost must exceed residual value.', 422);
        }

        $asset = FixedAsset::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => isset($data['branch_id']) ? (int) $data['branch_id'] : null,
            'asset_code' => $data['asset_code'],
            'name' => $data['name'],
            'category' => $data['category'] ?? null,
            'chart_account_id' => $this->accountId($data['chart_account_id'] ?? null, '1500'),
            'accumulated_account_id' => $this->accountId($data['accumulated_account_id'] ?? null, '1510'),
            'expense_account_id' => $this->accountId($data['expense_account_id'] ?? null, '5600'),
            'acquisition_date' => $data['acquisition_date'] ?? now()->toDateString(),
            'cost' => $cost,
            'residual_value' => $residual,
            'useful_life_months' => (int) $data['useful_life_months'],
            'status' => 'active',
            'created_by' => $user->id,
        ]);

        AuditLog::record('fixed_asset.created', 'fixed_asset', (int) $asset->id, ['code' => $asset->asset_code]);

        return $asset->load(['chartAccount', 'accumulatedAccount']);
    }

    public function update(User $user, FixedAsset $asset, array $data): FixedAsset
    {
        $asset->fill(array_filter([
            'name' => $data['name'] ?? null,
            'category' => array_key_exists('category', $data) ? $data['category'] : null,
        ], fn ($value) => $value !== null))->save();

        AuditLog::record('fixed_asset.updated', 'fixed_asset', (int) $asset->id, $data);

        return $asset->load(['chartAccount', 'accumulatedAccount']);
    }

    public function dispose(User $user, FixedAsset $asset, array $data): FixedAsset
    {
        if ($asset->status === 'disposed') {
            throw new ApiException('ASSET_ALREADY_DISPOSED', 'This asset is already disposed.', 422);
        }

        return DB::transaction(function () use ($user, $asset, $data) {
            $date = $data['date'] ?? now()->toDateString();
            $proceeds = round((float) ($data['proceeds'] ?? 0), 2);
            $accumulated = round((float) $asset->accumulated_depreciation, 2);

            $lines = [];
            if ($proceeds > 0) {
                $lines[] = $this->line($this->accountId(null, '1100'), $proceeds, 0);
            }
            if ($accumulated > 0) {
                $lines[] = $this->line((int) $asset->accumulated_account_id, $accumulated, 0);
            }
            $lines[] = $this->line((int) $asset->chart_account_id, 0, round((float) $asset->cost, 2));

            $balancing = round((float) $asset->cost - $proceeds - $accumulated, 2);
            if ($balancing > 0) {
                $lines[] = $this->line($this->accountId(null, '5500'), $balancing, 0);
            } elseif ($balancing < 0) {
                $lines[] = $this->line($this->accountId(null, '4200'), 0, abs($balancing));
            }

            $this->journal->postForSource(
                $user,
                'fixed_asset_disposal',
                (int) $asset->id,
                'Disposal of '.$asset->name,
                $date,
                $lines,
                $asset->branch_id,
            );

            $asset->forceFill([
                'status' => 'disposed',
                'disposal_date' => $date,
                'disposal_proceeds' => $proceeds,
            ])->save();

            AuditLog::record('fixed_asset.disposed', 'fixed_asset', (int) $asset->id, [
                'proceeds' => $proceeds,
            ]);

            return $asset->load(['chartAccount', 'accumulatedAccount']);
        });
    }

    /** @return array<int, array<string, mixed>> */
    public function preview(string $period): array
    {
        $start = $this->normalize($period);
        $end = Carbon::parse($start)->endOfMonth()->toDateString();

        return FixedAsset::query()
            ->with('expenseAccount')
            ->where('business_id', TenantContext::businessId())
            ->where('status', 'active')
            ->whereDate('acquisition_date', '<=', $end)
            ->get()
            ->filter(function (FixedAsset $asset) {
                return $asset->accumulated_depreciation < ((float) $asset->cost - (float) $asset->residual_value);
            })
            ->map(function (FixedAsset $asset) {
                $remaining = round(
                    (float) $asset->cost - (float) $asset->residual_value - (float) $asset->accumulated_depreciation,
                    2,
                );

                return array_merge($asset->present(), [
                    'amount' => min($asset->monthlyDepreciation(), $remaining),
                    'expense_account_id' => (int) $asset->expense_account_id,
                ]);
            })
            ->sortBy('code')
            ->values()
            ->all();
    }

    public function run(User $user, string $period): DepreciationRun
    {
        $start = $this->normalize($period);
        $existing = DepreciationRun::query()
            ->where('business_id', TenantContext::businessId())
            ->whereDate('period', $start)
            ->first();
        if ($existing !== null) {
            return $existing;
        }

        $rows = $this->preview($start);
        if (count($rows) === 0) {
            throw new ApiException('NO_DEPRECIABLE_ASSETS', 'No assets require depreciation for this period.', 422);
        }

        return DB::transaction(function () use ($user, $start, $rows) {
            $run = DepreciationRun::create([
                'business_id' => TenantContext::businessId(),
                'period' => $start,
                'total_amount' => 0,
                'asset_count' => count($rows),
                'status' => 'posted',
                'created_by' => $user->id,
            ]);

            $lines = [];
            $total = 0.0;
            foreach ($rows as $row) {
                $amount = round((float) $row['amount'], 2);
                if ($amount <= 0) {
                    continue;
                }
                $lines[] = $this->line((int) $row['expense_account_id'], $amount, 0);
                $lines[] = $this->line($this->accountId(null, '1510'), 0, $amount);
                $total += $amount;
            }

            $this->journal->postForSource(
                $user,
                'depreciation_run',
                (int) $run->id,
                'Depreciation '.Carbon::parse($start)->format('F Y'),
                $start,
                $lines,
            );

            foreach ($rows as $row) {
                $asset = FixedAsset::query()->findOrFail((int) $row['id']);
                $asset->forceFill([
                    'accumulated_depreciation' => round(
                        (float) $asset->accumulated_depreciation + (float) $row['amount'],
                        2,
                    ),
                ])->save();
            }

            $run->forceFill(['total_amount' => round($total, 2)])->save();

            AuditLog::record('fixed_asset.depreciation_run', 'depreciation_run', (int) $run->id, [
                'period' => $start,
                'total_amount' => round($total, 2),
            ]);

            return $run->load('creator');
        });
    }

    public function runs(int $perPage = 15): LengthAwarePaginator
    {
        return DepreciationRun::query()
            ->with('creator')
            ->orderByDesc('period')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    private function line(int $accountId, float $debit, float $credit): array
    {
        return ['account_id' => $accountId, 'debit' => $debit, 'credit' => $credit];
    }

    private function accountId(mixed $value, string $fallbackCode): int
    {
        if ($value !== null && $value !== '') {
            return (int) $value;
        }

        return (int) Account::query()->where('code', $fallbackCode)->firstOrFail()->id;
    }

    private function normalize(string $period): string
    {
        try {
            return Carbon::parse($period)->startOfMonth()->toDateString();
        } catch (\Throwable) {
            throw new ApiException('INVALID_PERIOD', 'The period must be a valid month.', 422);
        }
    }
}
