<?php

namespace App\Http\Controllers;

use App\Models\FinancialAudit;
use App\Models\FinancialAuditLine;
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

        $paginator = FinancialAudit::query()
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
            'review_status' => ['required', 'in:pending,confirmed,mismatch,missing_evidence,disputed,not_applicable'],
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
        fputcsv($handle, ['Sale', 'Date', 'Customer', 'Rep', 'Branch', 'Amount', 'Method', 'Review', 'Bank Ref', 'Bank Amount', 'Comment']);

        foreach ($data['lines'] as $line) {
            fputcsv($handle, [
                $line['sale_reference'], $line['sale_date'], $line['customer_name'],
                $line['sales_rep'], $line['branch'], $line['amount'], $line['payment_method'],
                $line['review_status'], $line['bank_reference'], $line['bank_amount'], $line['comment'],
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
