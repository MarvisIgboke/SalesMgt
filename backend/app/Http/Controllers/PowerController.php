<?php

namespace App\Http\Controllers;

use App\Models\PowerLog;
use App\Models\PowerSource;
use App\Services\PowerService;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class PowerController extends Controller
{
    public function __construct(private readonly PowerService $power)
    {
    }

    public function sources(Request $request)
    {
        abort_unless($request->user()->can('power.view'), 403);

        return ApiResponse::success(
            PowerSource::query()
                ->when(
                    $this->branchId($request) !== null,
                    fn ($q) => $q->where(fn ($q) => $q->where('branch_id', $this->branchId($request))->orWhereNull('branch_id')),
                )
                ->orderBy('sort_order')
                ->get()
                ->map(fn (PowerSource $source) => $source->present())
                ->all(),
        );
    }

    public function storeSource(Request $request)
    {
        abort_unless($request->user()->can('power.manage'), 403);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'code' => ['nullable', 'string', 'max:20'],
            'type' => ['nullable', 'in:mains,generator,inverter,solar,other'],
            'description' => ['nullable', 'string', 'max:255'],
            'hourly_cost' => ['nullable', 'numeric', 'min:0'],
            'branch_id' => ['nullable', 'integer'],
            'is_active' => ['nullable', 'boolean'],
            'sort_order' => ['nullable', 'integer', 'min:0'],
        ]);

        return ApiResponse::success($this->power->createSource($request->user(), $data)->present(), 'Power source created.');
    }

    public function updateSource(Request $request, int $source)
    {
        abort_unless($request->user()->can('power.manage'), 403);

        $model = PowerSource::query()->findOrFail($source);
        $data = $request->validate([
            'name' => ['nullable', 'string', 'max:80'],
            'code' => ['nullable', 'string', 'max:20'],
            'type' => ['nullable', 'in:mains,generator,inverter,solar,other'],
            'description' => ['nullable', 'string', 'max:255'],
            'hourly_cost' => ['nullable', 'numeric', 'min:0'],
            'is_active' => ['nullable', 'boolean'],
            'sort_order' => ['nullable', 'integer', 'min:0'],
        ]);

        return ApiResponse::success($this->power->updateSource($model, $data)->present(), 'Power source updated.');
    }

    public function destroySource(Request $request, int $source)
    {
        abort_unless($request->user()->can('power.manage'), 403);

        $model = PowerSource::query()->findOrFail($source);
        $this->power->deleteSource($model);

        return ApiResponse::success(null, 'Power source deleted.');
    }

    public function start(Request $request)
    {
        abort_unless($request->user()->can('power.record'), 403);

        $data = $request->validate([
            'power_source_id' => ['required', 'integer', 'exists:power_sources,id'],
            'branch_id' => ['nullable', 'integer'],
            'started_at' => ['nullable', 'date'],
            'start_note' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success($this->power->start($request->user(), $data)->present(), 'Power source switched ON.');
    }

    public function stop(Request $request, int $log)
    {
        abort_unless($request->user()->can('power.record'), 403);

        $model = PowerLog::query()->findOrFail($log);
        $data = $request->validate([
            'stopped_at' => ['nullable', 'date'],
            'stop_note' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success($this->power->stop($request->user(), $model, $data)->present(), 'Power source switched OFF.');
    }

    public function correct(Request $request, int $log)
    {
        abort_unless($request->user()->can('power.record'), 403);

        $model = PowerLog::query()->findOrFail($log);
        $data = $request->validate([
            'started_at' => ['nullable', 'date'],
            'stopped_at' => ['nullable', 'date'],
            'start_note' => ['nullable', 'string', 'max:255'],
            'stop_note' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success($this->power->correct($request->user(), $model, $data)->present(), 'Power log corrected.');
    }

    public function cancel(Request $request, int $log)
    {
        // Managers cancel their own running logs; admins void completed logs.
        abort_unless($request->user()->can('power.record') || $request->user()->can('power.manage'), 403);

        $model = PowerLog::query()->findOrFail($log);
        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->power->cancel($request->user(), $model, $data['reason'] ?? null)->present(),
            'Power log cancelled.',
        );
    }

    public function logs(Request $request)
    {
        abort_unless($request->user()->can('power.view'), 403);

        $paginator = PowerLog::query()
            ->with(['source', 'starter', 'stopper'])
            ->when($request->filled('power_source_id'), fn ($q) => $q->where('power_source_id', (int) $request->query('power_source_id')))
            ->when($request->filled('date'), fn ($q) => $q->whereDate('started_at', $request->query('date')))
            ->when($this->branchId($request) !== null, fn ($q) => $q->where('branch_id', $this->branchId($request)))
            ->orderByDesc('started_at')
            ->paginate(min(max((int) $request->query('per_page', 20), 1), 100));

        return ApiResponse::paginator($paginator, map: fn (PowerLog $log) => $log->present());
    }

    public function today(Request $request)
    {
        abort_unless($request->user()->can('power.view'), 403);

        return ApiResponse::success($this->power->today($this->branchId($request)));
    }

    public function daily(Request $request)
    {
        abort_unless($request->user()->can('power.view'), 403);

        return ApiResponse::success($this->power->daily(
            $request->filled('from') ? Carbon::parse($request->query('from'))->startOfDay() : null,
            $request->filled('to') ? Carbon::parse($request->query('to'))->endOfDay() : null,
            $this->branchId($request),
            $request->filled('power_source_id') ? (int) $request->query('power_source_id') : null,
        ));
    }

    public function export(Request $request)
    {
        abort_unless($request->user()->can('power.view'), 403);

        $rows = $this->power->daily(
            $request->filled('from') ? Carbon::parse($request->query('from'))->startOfDay() : null,
            $request->filled('to') ? Carbon::parse($request->query('to'))->endOfDay() : null,
            $this->branchId($request),
            $request->filled('power_source_id') ? (int) $request->query('power_source_id') : null,
        );

        $handle = fopen('php://temp', 'w+');
        fputcsv($handle, ['Date', 'Source', 'Branch', 'ON Minutes', 'OFF Minutes', 'Sessions', 'Longest Run', 'Estimated Cost']);
        foreach ($rows as $row) {
            fputcsv($handle, [
                $row['date'], $row['source_name'], $row['branch_name'] ?? '', $row['total_on_minutes'],
                $row['total_off_minutes'], $row['sessions'], $row['longest_on_minutes'], $row['estimated_cost'],
            ]);
        }

        rewind($handle);
        $content = stream_get_contents($handle);
        fclose($handle);

        return response($content, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="power-daily.csv"',
        ]);
    }

    private function branchId(Request $request): ?int
    {
        return $request->filled('branch_id') ? (int) $request->query('branch_id') : TenantContext::branchId();
    }
}
