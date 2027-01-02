<?php

namespace App\Http\Controllers;

use App\Models\Audit;
use App\Services\AuditService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class StockAuditController extends Controller
{
    public function __construct(private readonly AuditService $audits)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('audit.view'), 403);

        $query = Audit::query()
            ->with(['branch', 'auditor', 'executor'])
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->query('status')))
            ->when($request->filled('vault'), fn ($q) => $q->where('vault', $request->query('vault')))
            ->when($request->filled('branch_id'), fn ($q) => $q->where('branch_id', (int) $request->query('branch_id')))
            ->when($request->filled('from'), fn ($q) => $q->where('audit_date', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->where('audit_date', '<=', $request->query('to')));
        \App\Support\TenantContext::scopeToBranch($query);
        $paginator = $query->orderByDesc('id')
            ->paginate(min(max((int) $request->query('per_page', 20), 1), 100));

        return ApiResponse::paginator($paginator, map: fn (Audit $audit) => $audit->present());
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('audit.record'), 403);

        $data = $request->validate([
            'branch_id' => ['nullable', 'integer'],
            'vault' => ['nullable', 'in:pos_sale,store,expired_damaged'],
            'audit_date' => ['nullable', 'date'],
        ]);

        return ApiResponse::success(
            $this->audits->create($request->user(), $data)->present(true),
            'Audit draft created.',
        );
    }

    public function show(Request $request, int $audit)
    {
        abort_unless($request->user()->can('audit.view'), 403);

        $model = Audit::query()->with(['branch', 'auditor', 'executor', 'lines', 'executions'])->findOrFail($audit);

        return ApiResponse::success($this->presentWithHash($model));
    }

    public function update(Request $request, int $audit)
    {
        abort_unless($request->user()->can('audit.record'), 403);

        $model = Audit::query()->findOrFail($audit);
        $data = $request->validate([
            'general_findings' => ['nullable', 'string', 'max:5000'],
            'recommendations' => ['nullable', 'string', 'max:5000'],
            'lines' => ['nullable', 'array'],
            'lines.*.id' => ['required', 'integer'],
            'lines.*.counted_qty' => ['nullable', 'numeric', 'min:0'],
            'lines.*.note' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->audits->update($model, $request->user(), $data)->present(true),
            'Audit updated.',
        );
    }

    public function submit(Request $request, int $audit)
    {
        abort_unless($request->user()->can('audit.record'), 403);

        $model = Audit::query()->findOrFail($audit);

        return ApiResponse::success(
            $this->audits->submit($model, $request->user())->present(true),
            'Audit submitted for review.',
        );
    }

    public function execute(Request $request, int $audit)
    {
        abort_unless($request->user()->can('audit.execute'), 403);

        $model = Audit::query()->with(['lines', 'executions'])->findOrFail($audit);

        return ApiResponse::success(
            $this->audits->execute($model, $request->user())->present(true),
            'Audit executed. Stock updated.',
        );
    }

    public function cancel(Request $request, int $audit)
    {
        abort_unless($request->user()->can('audit.view'), 403);

        $model = Audit::query()->findOrFail($audit);
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:255']]);

        if ($model->status === 'draft' && (int) $model->auditor_id !== (int) $request->user()->id) {
            abort(403, 'Only the assigned auditor can cancel a draft.');
        }

        return ApiResponse::success(
            $this->audits->cancel($model, $request->user(), $data['reason'] ?? null)->present(true),
            'Audit cancelled.',
        );
    }

    public function export(Request $request, int $audit)
    {
        abort_unless($request->user()->can('audit.view'), 403);

        $model = Audit::query()->with(['branch', 'auditor', 'executor', 'lines', 'executions'])->findOrFail($audit);
        $data = $this->presentWithHash($model);

        $handle = fopen('php://temp', 'w+');
        fputcsv($handle, ['Auditor Report', $data['reference']]);
        fputcsv($handle, ['Date', $data['audit_date'], 'Branch', $data['branch_name'] ?? '', 'Vault', $data['vault_label'] ?? '']);
        fputcsv($handle, ['Auditor', $data['auditor_name'] ?? '', 'Status', $data['status']]);
        fputcsv($handle, ['Findings', $data['general_findings'] ?? '']);
        fputcsv($handle, ['Recommendations', $data['recommendations'] ?? '']);
        fputcsv($handle, []);
        fputcsv($handle, ['Product', 'SKU', 'Batch No', 'Expiry', 'Freshness', 'Category', 'System Qty', 'Counted Qty', 'Variance', 'Value Variance', 'Note']);

        foreach ($data['lines'] as $line) {
            fputcsv($handle, [
                $line['product_name'], $line['sku'], $line['batch_number'] ?? '',
                $line['expiry_date'] ?? '', $line['freshness_date'] ?? '', $line['category'],
                $line['system_qty'], $line['counted_qty'], $line['variance_qty'],
                $line['variance_value'], $line['note'],
            ]);
        }

        fputcsv($handle, []);
        fputcsv($handle, ['Audit hash', $data['audit_hash']]);

        rewind($handle);
        $content = stream_get_contents($handle);
        fclose($handle);

        return response($content, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="'.str_replace('-', '_', $data['reference']).'.csv"',
        ]);
    }

    private function presentWithHash(Audit $audit): array
    {
        $data = $audit->present(true);
        $data['audit_hash'] = hash('sha256', json_encode([
            $data['reference'],
            $data['audit_date'],
            $data['status'],
            $data['summary'],
            $data['lines'],
        ]));

        return $data;
    }
}
