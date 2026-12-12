<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Notification;
use App\Models\PowerDailySummary;
use App\Models\PowerLog;
use App\Models\PowerSource;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class PowerService
{
    public function createSource(User $user, array $data): PowerSource
    {
        $source = PowerSource::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => $data['branch_id'] ?? null,
            'name' => trim((string) $data['name']),
            'code' => $data['code'] ?? null,
            'type' => $data['type'] ?? 'other',
            'description' => $data['description'] ?? null,
            'hourly_cost' => (float) ($data['hourly_cost'] ?? 0),
            'is_active' => (bool) ($data['is_active'] ?? true),
            'sort_order' => (int) ($data['sort_order'] ?? 0),
        ]);

        AuditLog::record('power.source_created', 'power_source', $source->id, ['name' => $source->name]);

        return $source;
    }

    public function updateSource(PowerSource $source, array $data): PowerSource
    {
        $source->fill(array_filter([
            'name' => isset($data['name']) ? trim((string) $data['name']) : null,
            'code' => $data['code'] ?? null,
            'type' => $data['type'] ?? null,
            'description' => $data['description'] ?? null,
            'hourly_cost' => $data['hourly_cost'] ?? null,
            'is_active' => $data['is_active'] ?? null,
            'sort_order' => $data['sort_order'] ?? null,
        ], fn ($value) => $value !== null))->save();

        AuditLog::record('power.source_updated', 'power_source', $source->id, ['name' => $source->name]);

        return $source->fresh();
    }

    public function start(User $user, array $data): PowerLog
    {
        $source = PowerSource::query()->findOrFail((int) $data['power_source_id']);
        $branchId = $data['branch_id'] ?? TenantContext::branchId();
        $startedAt = isset($data['started_at'])
            ? Carbon::parse((string) $data['started_at'])
            : now();

        if ($startedAt->gt(now())) {
            throw new ApiException('validation_error', 'Start time cannot be in the future.', 422);
        }

        $running = PowerLog::query()
            ->where('power_source_id', $source->id)
            ->where('branch_id', $branchId)
            ->where('status', 'running')
            ->first();

        if ($running !== null) {
            throw new ApiException(
                'SOURCE_ALREADY_ON',
                sprintf('%s is already ON (started %s).', $source->name, $running->started_at->diffForHumans()),
                422,
            );
        }

        $log = PowerLog::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => $branchId,
            'power_source_id' => $source->id,
            'started_at' => $startedAt,
            'started_by' => $user->id,
            'start_note' => $data['start_note'] ?? null,
            'status' => 'running',
        ]);

        AuditLog::record('power.started', 'power_log', $log->id, ['source' => $source->name]);

        return $log->load('source');
    }

    public function stop(User $user, PowerLog $log, array $data): PowerLog
    {
        if ($log->status !== 'running') {
            throw new ApiException('LOG_NOT_RUNNING', 'This power source is already OFF.', 422);
        }

        $stoppedAt = isset($data['stopped_at'])
            ? Carbon::parse((string) $data['stopped_at'])
            : now();

        if ($stoppedAt->gt(now())) {
            throw new ApiException('validation_error', 'Stop time cannot be in the future.', 422);
        }

        if ($stoppedAt->lte($log->started_at)) {
            throw new ApiException('validation_error', 'Stop time must be after the start time.', 422);
        }

        $minutes = max(1, (int) ceil($log->started_at->diffInMinutes($stoppedAt)));

        $log->forceFill([
            'stopped_at' => $stoppedAt,
            'stopped_by' => $user->id,
            'stop_note' => $data['stop_note'] ?? null,
            'status' => 'completed',
            'duration_minutes' => $minutes,
        ])->save();

        $this->rebuildSummaries($log);

        AuditLog::record('power.stopped', 'power_log', $log->id, [
            'source' => $log->source?->name,
            'duration_minutes' => $minutes,
        ]);

        return $log->fresh('source');
    }

    public function correct(User $user, PowerLog $log, array $data): PowerLog
    {
        if ($log->status !== 'completed') {
            throw new ApiException('LOG_NOT_COMPLETED', 'Only completed logs can be corrected.', 422);
        }

        if (! $log->started_at->isSameDay(now()) || (int) $log->started_by !== (int) $user->id) {
            throw new ApiException('FORBIDDEN', 'Only today\'s own logs can be corrected.', 403);
        }

        $startedAt = isset($data['started_at']) ? Carbon::parse($data['started_at']) : $log->started_at;
        $stoppedAt = isset($data['stopped_at']) ? Carbon::parse($data['stopped_at']) : $log->stopped_at;

        if ($stoppedAt->lte($startedAt)) {
            throw new ApiException('validation_error', 'Stop time must be after the start time.', 422);
        }

        $old = [
            'started_at' => $log->started_at?->toIso8601String(),
            'stopped_at' => $log->stopped_at?->toIso8601String(),
        ];

        $log->forceFill([
            'started_at' => $startedAt,
            'stopped_at' => $stoppedAt,
            'duration_minutes' => max(1, (int) ceil($startedAt->diffInMinutes($stoppedAt))),
            'start_note' => $data['start_note'] ?? $log->start_note,
            'stop_note' => $data['stop_note'] ?? $log->stop_note,
        ])->save();

        $this->rebuildSummaries($log);

        AuditLog::record('power.corrected', 'power_log', $log->id, [
            'old' => $old,
            'new' => [
                'started_at' => $startedAt->toIso8601String(),
                'stopped_at' => $stoppedAt->toIso8601String(),
            ],
        ]);

        return $log->fresh('source');
    }

    public function cancel(PowerLog $log): PowerLog
    {
        if (! in_array($log->status, ['running', 'completed'], true)) {
            throw new ApiException('LOG_NOT_CANCELLABLE', 'This log can no longer be cancelled.', 422);
        }

        $log->forceFill(['status' => 'cancelled'])->save();
        $this->rebuildSummaries($log);

        AuditLog::record('power.cancelled', 'power_log', $log->id, []);

        return $log->fresh('source');
    }

    public function today(?int $branchId): array
    {
        $sources = PowerSource::query()
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId)->orWhereNull('branch_id'))
            ->orderBy('sort_order')
            ->get();

        $running = PowerLog::query()
            ->where('status', 'running')
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->get()
            ->keyBy('power_source_id');

        $cards = $sources->map(function (PowerSource $source) use ($running) {
            $log = $running->get($source->id);
            $summary = PowerDailySummary::query()
                ->where('power_source_id', $source->id)
                ->whereDate('date', today())
                ->where('branch_id', $source->branch_id)
                ->first();

            return [
                'source' => $source->present(),
                'is_on' => $log !== null,
                'log' => $log?->present(),
                'on_minutes_today' => (int) ($summary?->total_on_minutes ?? 0)
                    + ($log !== null ? (int) $log->started_at->diffInMinutes(now()) : 0),
                'estimated_cost_today' => (float) ($summary?->estimated_cost ?? 0),
            ];
        })->all();

        return [
            'date' => today()->toDateString(),
            'cards' => $cards,
            'total_on_minutes' => array_sum(array_column($cards, 'on_minutes_today')),
            'estimated_cost' => round(array_sum(array_column($cards, 'estimated_cost_today')), 2),
            'gaps' => $this->gaps($branchId, today()),
        ];
    }

    public function daily(?Carbon $from, ?Carbon $to, ?int $branchId, ?int $sourceId): array
    {
        return PowerDailySummary::query()
            ->with('source')
            ->when($from !== null, fn ($q) => $q->where('date', '>=', $from->toDateString()))
            ->when($to !== null, fn ($q) => $q->where('date', '<=', $to->toDateString()))
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->when($sourceId !== null, fn ($q) => $q->where('power_source_id', $sourceId))
            ->orderByDesc('date')
            ->orderBy('power_source_id')
            ->get()
            ->map(fn (PowerDailySummary $summary) => $summary->present())
            ->all();
    }

    private function gaps(?int $branchId, Carbon $day): array
    {
        $logs = PowerLog::query()
            ->whereDate('started_at', $day->toDateString())
            ->where('status', '!=', 'cancelled')
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->get(['power_source_id', 'started_at', 'stopped_at']);

        $intervals = $logs->map(fn (PowerLog $log) => [
            'start' => $log->started_at->copy(),
            'end' => $log->stopped_at?->copy() ?? now(),
        ])->sortBy('start')->values();

        $gaps = [];
        $cursor = $day->copy()->startOfDay();

        foreach ($intervals as $interval) {
            if ($interval['start']->gt($cursor)) {
                $minutes = (int) $cursor->diffInMinutes($interval['start']);
                if ($minutes >= 5) {
                    $gaps[] = [
                        'from' => $cursor->toIso8601String(),
                        'to' => $interval['start']->toIso8601String(),
                        'minutes' => $minutes,
                    ];
                }
            }
            if ($interval['end']->gt($cursor)) {
                $cursor = $interval['end'];
            }
        }

        if ($cursor->lt($day->copy()->endOfDay())) {
            $minutes = (int) $cursor->diffInMinutes($day->copy()->endOfDay());
            if ($minutes >= 5) {
                $gaps[] = [
                    'from' => $cursor->toIso8601String(),
                    'to' => $day->copy()->endOfDay()->toIso8601String(),
                    'minutes' => $minutes,
                ];
            }
        }

        return $gaps;
    }

    private function rebuildSummaries(PowerLog $log): void
    {
        $dates = collect([$log->started_at->copy()->startOfDay()]);

        if ($log->stopped_at !== null && ! $log->stopped_at->isSameDay($log->started_at)) {
            $dates->push($log->stopped_at->copy()->startOfDay());
        }

        foreach ($dates as $date) {
            $dayStart = $date->copy()->startOfDay();
            $dayEnd = $date->copy()->endOfDay();

            $logs = PowerLog::query()
                ->where('power_source_id', $log->power_source_id)
                ->where('branch_id', $log->branch_id)
                ->where('status', 'completed')
                ->where('started_at', '<=', $dayEnd)
                ->where(function ($q) use ($dayStart) {
                    $q->whereNull('stopped_at')->orWhere('stopped_at', '>=', $dayStart);
                })
                ->get(['started_at', 'stopped_at']);

            $minutes = 0;
            $longest = 0;

            foreach ($logs as $entry) {
                $start = $entry->started_at->copy()->max($dayStart);
                $end = ($entry->stopped_at?->copy() ?? $dayEnd)->min($dayEnd);
                $duration = max(0, (int) ceil($start->diffInMinutes($end)));
                $minutes += $duration;
                $longest = max($longest, $duration);
            }

            $minutes = min($minutes, 1440);
            $source = PowerSource::query()->find($log->power_source_id);

            PowerDailySummary::query()->updateOrCreate(
                [
                    'branch_id' => $log->branch_id,
                    'power_source_id' => $log->power_source_id,
                    'date' => $date->toDateString(),
                ],
                [
                    'business_id' => $log->business_id,
                    'total_on_minutes' => $minutes,
                    'total_off_minutes' => 1440 - $minutes,
                    'sessions' => $logs->count(),
                    'longest_on_minutes' => $longest,
                    'estimated_cost' => round($minutes / 60 * (float) ($source?->hourly_cost ?? 0), 2),
                    'computed_at' => now(),
                ],
            );
        }
    }
}
