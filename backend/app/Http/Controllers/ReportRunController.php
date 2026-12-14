<?php

namespace App\Http\Controllers;

use App\Models\ReportRun;
use App\Models\ReportSubmission;
use App\Models\User;
use App\Services\ReportRunService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class ReportRunController extends Controller
{
    public function __construct(private readonly ReportRunService $runs)
    {
    }

    public function catalogue(Request $request)
    {
        abort_unless($request->user()->canAny(['report.view', 'report.generate']), 403);

        return ApiResponse::success($this->runs->catalogue());
    }

    public function recipients(Request $request)
    {
        abort_unless($request->user()->can('report.submit'), 403);

        return ApiResponse::success(
            User::query()
                ->where('is_active', true)
                ->get()
                ->filter(fn (User $user) => $user->can('report.acknowledge'))
                ->values()
                ->map(fn (User $user) => [
                    'id' => (int) $user->id,
                    'name' => $user->name,
                    'position' => $user->roles->first()?->name,
                ])->all(),
        );
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('report.view'), 403);

        $paginator = $this->runs->list(
            $request->only(['report_type', 'branch_id', 'status', 'from', 'to']),
            (int) $request->query('per_page', 15),
        );

        return ApiResponse::paginator($paginator, map: fn (ReportRun $run) => $run->present());
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('report.generate'), 403);

        $data = $request->validate([
            'report_type' => ['required', 'string'],
            'branch_id' => ['nullable', 'integer'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'customer_id' => ['nullable', 'integer'],
            'revision_of' => ['nullable', 'integer'],
        ]);

        return ApiResponse::success(
            $this->runs->generate($request->user(), $data)->present(),
            'Report generated and frozen.',
        );
    }

    public function show(Request $request, int $run)
    {
        abort_unless($request->user()->can('report.view'), 403);

        $model = ReportRun::query()->findOrFail($run);

        return ApiResponse::success($model->present(true));
    }

    public function verify(Request $request, int $run)
    {
        $model = ReportRun::query()->findOrFail($run);

        return ApiResponse::success(
            $this->runs->verify($request->user(), $model)->present(),
            'Report verified.',
        );
    }

    public function return(Request $request, int $run)
    {
        $data = $request->validate(['reason' => ['required', 'string', 'max:500']]);
        $model = ReportRun::query()->findOrFail($run);

        return ApiResponse::success(
            $this->runs->returnForRevision($request->user(), $model, $data['reason'])->present(),
            'Report returned for revision.',
        );
    }

    public function submit(Request $request, int $run)
    {
        $data = $request->validate([
            'recipients' => ['required', 'array', 'min:1'],
            'recipients.*' => ['integer'],
        ]);
        $model = ReportRun::query()->findOrFail($run);

        return ApiResponse::success(
            $this->runs->submit($request->user(), $model, $data['recipients'])->present(true),
            'Report submitted to management.',
        );
    }

    public function acknowledge(Request $request, int $run)
    {
        $data = $request->validate(['notes' => ['nullable', 'string', 'max:500']]);
        $model = ReportRun::query()->findOrFail($run);

        return ApiResponse::success(
            $this->runs->acknowledge($request->user(), $model, $data['notes'] ?? null)->present(),
            'Report acknowledged.',
        );
    }

    public function reject(Request $request, int $run)
    {
        $data = $request->validate(['reason' => ['required', 'string', 'max:500']]);
        $model = ReportRun::query()->findOrFail($run);

        return ApiResponse::success(
            $this->runs->reject($request->user(), $model, $data['reason'])->present(),
            'Report rejected.',
        );
    }

    public function inbox(Request $request)
    {
        abort_unless($request->user()->can('report.acknowledge'), 403);

        $paginator = $this->runs->inbox($request->user(), (int) $request->query('per_page', 15));

        return ApiResponse::paginator($paginator, map: fn (ReportSubmission $submission) => $submission->present());
    }

    public function document(Request $request, int $run)
    {
        abort_unless($request->user()->can('report.view'), 403);

        $model = ReportRun::query()->findOrFail($run);

        return ApiResponse::success($model->payload ?? []);
    }

    public function export(Request $request, int $run)
    {
        abort_unless($request->user()->can('report.export'), 403);

        $model = ReportRun::query()->findOrFail($run);
        $payload = $model->payload ?? [];

        $handle = fopen('php://temp', 'w+');
        fputcsv($handle, [
            $payload['business_name'] ?? '', $payload['branch_name'] ?? '',
            $payload['report_name'] ?? '', ($payload['period_from'] ?? '').' to '.($payload['period_to'] ?? ''),
            $payload['user_name'] ?? '', $payload['user_position'] ?? '', $payload['report_date'] ?? '',
        ]);
        fputcsv($handle, []);

        foreach ($payload['sections'] ?? [] as $section) {
            fputcsv($handle, [$section['title'] ?? '']);
            foreach ($section['kpis'] ?? [] as $kpi) {
                fputcsv($handle, [$kpi['label'] ?? '', $kpi['value'] ?? '']);
            }
            if (! empty($section['columns'])) {
                fputcsv($handle, $section['columns']);
            }
            foreach ($section['rows'] ?? [] as $row) {
                fputcsv($handle, is_array($row) ? array_values($row) : [$row]);
            }
            fputcsv($handle, []);
        }
        fputcsv($handle, ['Audit hash', $model->audit_hash]);

        rewind($handle);
        $content = stream_get_contents($handle);
        fclose($handle);

        return response($content, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="'.$model->reference.'.csv"',
        ]);
    }

    public function consolidated(Request $request)
    {
        abort_unless($request->user()->can('report.view'), 403);

        $data = $request->validate([
            'report_type' => ['required', 'string'],
            'date' => ['required', 'date'],
        ]);

        return ApiResponse::success($this->runs->consolidated($data['report_type'], $data['date']));
    }
}
