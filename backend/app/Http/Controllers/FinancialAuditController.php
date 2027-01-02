<?php

namespace App\Http\Controllers;

use App\Models\FinancialAudit;
use App\Models\FinancialAuditLine;
use App\Models\FinancialAuditVariance;
use App\Services\FinancialAuditService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class FinancialAuditController extends Controller
{
    public function __construct(private readonly FinancialAuditService $audits)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('finance_audit.view'), 403);

        $query = FinancialAudit::query();
        \App\Support\TenantContext::scopeToBranch($query);
        $paginator = $query
            ->with(['auditor', 'finalizer'])
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->query('status')))
            ->when($request->filled('branch_id'), fn ($q) => $q->where('branch_id', (int) $request->query('branch_id')))
            ->when($request->filled('from'), fn ($q) => $q->where('period_from', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->where('period_to', '<=', $request->query('to')))
            ->orderByDesc('id')
            ->paginate(min(max((int) $request->query('per_page', 20), 1), 100));

        return ApiResponse::paginator($paginator, map: fn (FinancialAudit $audit) => $audit->present());
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('finance_audit.record'), 403);

        $data = $request->validate([
            'title' => ['required', 'string', 'max:150'],
            'categories' => ['nullable', 'array', 'min:1'],
            'categories.*' => ['required', 'string', 'in:'.implode(',', array_keys(FinancialAuditService::CATEGORIES))],
            'period_from' => ['required', 'date'],
            'period_to' => ['required', 'date'],
            'branch_id' => ['nullable', 'integer'],
        ]);

        return ApiResponse::success(
            $this->audits->create($request->user(), $data)->present(true),
            'Financial audit created.',
        );
    }

    public function show(Request $request, int $audit)
    {
        abort_unless($request->user()->can('finance_audit.view'), 403);

        $model = FinancialAudit::query()
            ->with(['auditor', 'finalizer', 'lines.reviews'])
            ->findOrFail($audit);
        $data = $model->present(true);
        $data['audit_hash'] = hash('sha256', json_encode([
            $data['reference'],
            $data['period_from'],
            $data['period_to'],
            $data['summary'],
            $data['lines'],
        ]));

        return ApiResponse::success($data);
    }

    public function review(Request $request, int $audit, int $line)
    {
        abort_unless($request->user()->can('finance_audit.record'), 403);

        $model = FinancialAudit::query()->findOrFail($audit);
        $lineModel = FinancialAuditLine::query()
            ->where('financial_audit_id', $model->id)
            ->findOrFail($line);

        $data = $request->validate([
            'review_status' => ['required', 'in:'.implode(',', FinancialAuditService::STATUSES)],
            'bank_reference' => ['nullable', 'string', 'max:120'],
            'bank_statement_date' => ['nullable', 'date'],
            'bank_amount' => ['nullable', 'numeric'],
            'comment' => ['nullable', 'string', 'max:2000'],
            'evidence' => ['nullable', 'file', 'max:4096', 'mimes:jpg,jpeg,png,pdf,webp'],
        ]);

        if ($request->hasFile('evidence')) {
            $data['evidence_path'] = '/storage/'.$request->file('evidence')->store('finance-audit', 'public');
        }

        return ApiResponse::success(
            $this->audits->review($lineModel, $request->user(), $data)->present(),
            'Review saved.',
        );
    }

    public function submit(Request $request, int $audit)
    {
        abort_unless($request->user()->can('finance_audit.record'), 403);

        $model = FinancialAudit::query()->findOrFail($audit);

        return ApiResponse::success(
            $this->audits->submit($model)->present(true),
            'Financial audit submitted for finalization.',
        );
    }

    public function finalize(Request $request, int $audit)
    {
        abort_unless($request->user()->can('finance_audit.finalize'), 403);

        $model = FinancialAudit::query()->findOrFail($audit);
        $data = $request->validate(['notes' => ['nullable', 'string', 'max:2000']]);

        return ApiResponse::success(
            $this->audits->finalize($model, $request->user(), $data['notes'] ?? null)->present(true),
            'Financial audit finalized.',
        );
    }

    public function cancel(Request $request, int $audit)
    {
        abort_unless($request->user()->can('finance_audit.view'), 403);

        $model = FinancialAudit::query()->findOrFail($audit);
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:255']]);

        if ($model->status === 'draft' && (int) $model->auditor_id !== (int) $request->user()->id) {
            abort(403, 'Only the assigned auditor can cancel a draft.');
        }

        return ApiResponse::success(
            $this->audits->cancel($model, $data['reason'] ?? null)->present(true),
            'Financial audit cancelled.',
        );
    }

    public function variances(Request $request)
    {
        abort_unless(
            $request->user()->can('finance_audit.view')
                || $request->user()->can('reports.view')
                || $request->user()->can('dashboard.view'),
            403,
        );

        $paginator = FinancialAuditVariance::query()
            ->with('audit')
            ->when($request->filled('audit_id'), fn ($q) => $q->where('financial_audit_id', (int) $request->query('audit_id')))
            ->when($request->filled('category'), fn ($q) => $q->where('category', $request->query('category')))
            ->when($request->filled('from'), fn ($q) => $q->where('transaction_date', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->where('transaction_date', '<=', $request->query('to')))
            ->orderByDesc('id')
            ->paginate(min(max((int) $request->query('per_page', 100), 1), 100));

        return ApiResponse::paginator($paginator, map: fn (FinancialAuditVariance $variance) => $variance->present());
    }

    public function export(Request $request, int $audit)
    {
        abort_unless($request->user()->can('finance_audit.view'), 403);

        $model = FinancialAudit::query()->with(['auditor', 'finalizer', 'lines'])->findOrFail($audit);
        $data = $model->present(true);

        $handle = fopen('php://temp', 'w+');
        fputcsv($handle, ['Financial Audit', $data['reference']]);
        fputcsv($handle, ['Period', $data['period_from'].' to '.$data['period_to']]);
        fputcsv($handle, ['Auditor', $data['auditor_name'] ?? '']);
        fputcsv($handle, ['Status', $data['status']]);
        fputcsv($handle, []);
        fputcsv($handle, ['Category', 'Reference', 'Date', 'Direction', 'Counterparty', 'Description', 'Amount', 'Method', 'Seen', 'Review', 'Bank Ref', 'Bank Amount', 'Variance', 'Comment']);

        foreach ($data['lines'] as $line) {
            fputcsv($handle, [
                $line['source_type'] ?? 'sale_payment', $line['sale_reference'], $line['sale_date'],
                $line['direction'], $line['counterparty'] ?? $line['customer_name'], $line['description'],
                $line['amount'], $line['payment_method'], $line['seen_at'] ?? '',
                $line['review_status'], $line['bank_reference'], $line['bank_amount'],
                $line['bank_variance'], $line['comment'],
            ]);
        }

        rewind($handle);
        $content = stream_get_contents($handle);
        fclose($handle);

        return response($content, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="'.str_replace('-', '_', $data['reference']).'.csv"',
        ]);
    }
}
