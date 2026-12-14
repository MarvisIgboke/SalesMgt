<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Notification;
use App\Models\ReportRun;
use App\Models\ReportSubmission;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\ReportCatalog;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class ReportRunService
{
    public function __construct(
        private readonly EndOfDayReportService $endOfDay,
        private readonly ReportService $reports,
        private readonly PowerService $power,
        private readonly CustomerLedgerService $ledger,
    ) {
    }

    public function catalogue(): array
    {
        return ReportCatalog::all();
    }

    public function generate(User $user, array $data): ReportRun
    {
        $type = (string) $data['report_type'];
        $definition = ReportCatalog::find($type);
        if ($definition === null) {
            throw new ApiException('UNKNOWN_REPORT', 'Unknown report type.', 422);
        }
        abort_unless($user->can($definition['permission']), 403);

        $branchId = array_key_exists('branch_id', $data)
            ? ($data['branch_id'] === '' || $data['branch_id'] === null ? null : (int) $data['branch_id'])
            : TenantContext::branchId();

        $isDaily = $type === 'end_of_day' || $type === 'power_log';
        $from = ! empty($data['from'])
            ? Carbon::parse($data['from'])->startOfDay()
            : ($isDaily ? now()->startOfDay() : now()->subDays(30)->startOfDay());
        $to = ! empty($data['to'])
            ? Carbon::parse($data['to'])->endOfDay()
            : ($isDaily ? now()->endOfDay() : now()->endOfDay());

        $previous = null;
        if (! empty($data['revision_of'])) {
            $previous = ReportRun::query()->findOrFail((int) $data['revision_of']);
            abort_unless((int) $previous->business_id === (int) TenantContext::businessId(), 403);
        }

        $document = $this->buildDocument($user, $definition, $branchId, $from, $to, $data);
        $hash = $this->hash($document);

        $run = DB::transaction(function () use ($user, $type, $branchId, $from, $to, $document, $hash, $previous) {
            return ReportRun::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'report_type' => $type,
                'reference' => ReferenceGenerator::make('RPT'),
                'period_from' => $from->toDateString(),
                'period_to' => $to->toDateString(),
                'revision' => $previous === null ? 1 : (int) $previous->revision + 1,
                'previous_run_id' => $previous?->id,
                'status' => 'generated',
                'payload' => $document,
                'audit_hash' => $hash,
                'generated_by' => $user->id,
            ]);
        });

        AuditLog::record('report.generated', 'report_run', $run->id, [
            'reference' => $run->reference,
            'type' => $type,
            'unit' => $run->branch?->name ?? 'All branches',
        ]);
        Notification::notify(
            (int) $user->id,
            'report.generated',
            'Report generated',
            sprintf('%s was generated for %s.', $definition['label'], $run->branch?->name ?? 'all units'),
            ['report_run_id' => $run->id, 'reference' => $run->reference],
            $branchId,
        );

        return $run->load('branch', 'generator');
    }

    public function list(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        return ReportRun::query()
            ->with(['branch', 'generator', 'verifier'])
            ->when(! empty($filters['report_type']), fn ($q) => $q->where('report_type', $filters['report_type']))
            ->when(! empty($filters['branch_id']), fn ($q) => $q->where('branch_id', (int) $filters['branch_id']))
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('period_from', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('period_to', '<=', $filters['to']))
            ->orderByDesc('period_from')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function verify(User $user, ReportRun $run): ReportRun
    {
        abort_unless($user->can('report.verify'), 403);
        if ($run->status !== 'generated') {
            throw new ApiException('REPORT_NOT_VERIFIABLE', 'Only a generated report can be verified.', 422);
        }

        $run->forceFill([
            'status' => 'verified',
            'verified_by' => $user->id,
            'verified_at' => now(),
        ])->save();

        AuditLog::record('report.verified', 'report_run', $run->id, ['reference' => $run->reference]);

        return $run->fresh();
    }

    public function returnForRevision(User $user, ReportRun $run, string $reason): ReportRun
    {
        abort_unless($user->can('report.verify'), 403);

        $run->forceFill([
            'status' => 'rejected',
            'rejected_by' => $user->id,
            'rejected_at' => now(),
            'notes' => $reason,
        ])->save();

        AuditLog::record('report.returned', 'report_run', $run->id, ['reason' => $reason]);
        $this->notifyGenerator($run, 'report.returned', 'Report returned for revision', $reason);

        return $run->fresh();
    }

    public function submit(User $user, ReportRun $run, array $recipientIds): ReportRun
    {
        abort_unless($user->can('report.submit'), 403);
        if (! in_array($run->status, ['verified', 'final'], true)) {
            throw new ApiException('REPORT_NOT_SUBMITTABLE', 'Verify the report before submitting it.', 422);
        }

        $recipients = User::query()
            ->whereIn('id', array_map('intval', $recipientIds))
            ->where('is_active', true)
            ->get();
        if ($recipients->isEmpty()) {
            throw new ApiException('NO_RECIPIENTS', 'Select at least one management recipient.', 422);
        }

        DB::transaction(function () use ($run, $recipients, $user) {
            foreach ($recipients as $recipient) {
                ReportSubmission::query()->firstOrCreate(
                    ['report_run_id' => $run->id, 'recipient_id' => $recipient->id],
                    ['business_id' => $run->business_id, 'status' => 'pending'],
                );
                Notification::notify(
                    (int) $recipient->id,
                    'report.submitted',
                    'Report submitted for review',
                    sprintf('%s submitted %s for your review.', $user->name, $run->reference),
                    ['report_run_id' => $run->id, 'reference' => $run->reference],
                    $run->branch_id,
                );
            }

            $run->forceFill([
                'status' => 'submitted',
                'submitted_by' => $user->id,
                'submitted_at' => now(),
            ])->save();
        });

        AuditLog::record('report.submitted', 'report_run', $run->id, [
            'reference' => $run->reference,
            'recipients' => $recipients->pluck('id')->all(),
        ]);

        return $run->fresh();
    }

    public function acknowledge(User $user, ReportRun $run, ?string $notes = null): ReportRun
    {
        $submission = $run->submissions()
            ->where('recipient_id', $user->id)
            ->where('status', 'pending')
            ->first();
        if ($submission === null) {
            throw new ApiException('NOT_A_RECIPIENT', 'You are not a pending recipient of this report.', 403);
        }

        DB::transaction(function () use ($submission, $run, $user, $notes) {
            $submission->forceFill([
                'status' => 'acknowledged',
                'notes' => $notes,
                'acted_at' => now(),
            ])->save();

            $remaining = $run->submissions()->where('status', 'pending')->count();
            if ($remaining === 0) {
                $run->forceFill([
                    'status' => 'final',
                    'acknowledged_by' => $user->id,
                    'acknowledged_at' => now(),
                ])->save();
            }
        });

        AuditLog::record('report.acknowledged', 'report_run', $run->id, ['reference' => $run->reference]);
        $this->notifyGenerator($run, 'report.acknowledged', 'Report acknowledged', sprintf('%s acknowledged %s.', $user->name, $run->reference));

        return $run->fresh();
    }

    public function reject(User $user, ReportRun $run, string $reason): ReportRun
    {
        $submission = $run->submissions()
            ->where('recipient_id', $user->id)
            ->where('status', 'pending')
            ->first();
        if ($submission === null) {
            throw new ApiException('NOT_A_RECIPIENT', 'You are not a pending recipient of this report.', 403);
        }

        $submission->forceFill([
            'status' => 'rejected',
            'notes' => $reason,
            'acted_at' => now(),
        ])->save();

        $run->forceFill([
            'status' => 'rejected',
            'rejected_by' => $user->id,
            'rejected_at' => now(),
            'notes' => $reason,
        ])->save();

        AuditLog::record('report.rejected', 'report_run', $run->id, ['reason' => $reason]);
        $this->notifyGenerator($run, 'report.rejected', 'Report rejected', $reason);

        return $run->fresh();
    }

    public function inbox(User $user, int $perPage = 15): LengthAwarePaginator
    {
        return ReportSubmission::query()
            ->with(['run.branch', 'run.generator'])
            ->where('recipient_id', $user->id)
            ->where('status', 'pending')
            ->orderByDesc('created_at')
            ->paginate($perPage);
    }

    public function consolidated(string $type, string $date): array
    {
        $definition = ReportCatalog::find($type);
        if ($definition === null) {
            throw new ApiException('UNKNOWN_REPORT', 'Unknown report type.', 422);
        }

        $runs = ReportRun::query()
            ->with('branch')
            ->where('report_type', $type)
            ->whereDate('period_from', $date)
            ->whereNotNull('branch_id')
            ->whereIn('status', ['verified', 'submitted', 'final'])
            ->get();

        $kpis = [];
        $units = [];
        foreach ($runs as $run) {
            $units[] = [
                'branch' => $run->branch?->name ?? 'Unit '.$run->branch_id,
                'reference' => $run->reference,
                'status' => $run->status,
            ];
            foreach ($run->payload['sections'][0]['kpis'] ?? [] as $kpi) {
                $key = $kpi['label'];
                $kpis[$key] = round(($kpis[$key] ?? 0) + (float) $kpi['value'], 2);
            }
        }

        return [
            'report_name' => $definition['label'].' — Consolidated',
            'date' => $date,
            'units' => $units,
            'kpis' => collect($kpis)->map(fn ($value, $label) => ['label' => $label, 'value' => $value])->values()->all(),
            'missing_units' => max(0, \App\Models\Branch::query()->where('is_active', true)->count() - $runs->count()),
        ];
    }

    /** Build the uniform print/export document from an existing report builder. */
    private function buildDocument(User $user, array $definition, ?int $branchId, Carbon $from, Carbon $to, array $data): array
    {
        $type = $definition['key'];
        $raw = $this->buildRaw($definition, $branchId, $from, $to, $data);
        $sections = $this->normalise($type, $raw);

        $business = $user->business;

        return [
            'report_name' => $definition['label'],
            'business_name' => $business?->name,
            'business_address' => $business?->address,
            'business_email' => $business?->email,
            'business_phone' => $business?->phone,
            'branch_name' => $branchId === null
                ? 'All branches'
                : (\App\Models\Branch::query()->whereKey($branchId)->value('name') ?? 'Branch'),
            'user_name' => $user->name,
            'user_position' => $user->roles->first()?->name ?? 'Staff',
            'report_date' => now()->toDateString(),
            'period_from' => $from->toDateString(),
            'period_to' => $to->toDateString(),
            'sections' => $sections,
            'raw' => $raw,
        ];
    }

    private function buildRaw(array $definition, ?int $branchId, Carbon $from, Carbon $to, array $data): array
    {
        return match ($definition['builder']) {
            'end_of_day' => $this->endOfDay->build($from->toDateString(), $branchId),
            'power' => [
                'rows' => $this->power->daily($from, $to, $branchId, null),
                'columns' => ['Date', 'Source', 'ON', 'OFF', 'Sessions', 'Longest', 'Cost'],
                'summary' => [],
            ],
            'customer_ledger' => $this->customerLedgerRaw($data),
            default => $this->reports->build([
                'report_type' => $definition['dataset'],
                'from' => $from->toDateString(),
                'to' => $to->toDateString(),
                'branch_id' => $branchId,
            ]),
        };
    }

    private function customerLedgerRaw(array $data): array
    {
        $customerId = isset($data['customer_id']) ? (int) $data['customer_id'] : null;
        if ($customerId === null) {
            return ['rows' => [], 'columns' => ['Date', 'Reference', 'Description', 'Debit', 'Credit', 'Balance'], 'summary' => []];
        }

        $customer = \App\Models\Customer::query()->findOrFail($customerId);

        return [
            'rows' => $this->ledger->statement($customer)['entries'],
            'columns' => ['Date', 'Reference', 'Description', 'Debit', 'Credit', 'Balance'],
            'summary' => [
                'opening_balance' => $this->ledger->statement($customer)['opening_balance'],
                'charges' => $this->ledger->statement($customer)['charges'],
                'payments' => $this->ledger->statement($customer)['payments'],
                'closing_balance' => $this->ledger->statement($customer)['closing_balance'],
            ],
        ];
    }

    private function normalise(string $type, array $raw): array
    {
        if ($type === 'end_of_day') {
            return $this->endOfDaySections($raw);
        }

        $sections = [];
        if (! empty($raw['summary'])) {
            $sections[] = [
                'title' => 'Summary',
                'kpis' => collect($raw['summary'])->map(fn ($value, $label) => [
                    'label' => ucwords(str_replace('_', ' ', $label)),
                    'value' => is_numeric($value) ? round((float) $value, 2) : $value,
                ])->values()->all(),
                'columns' => [],
                'rows' => [],
            ];
        }
        $sections[] = [
            'title' => 'Details',
            'kpis' => [],
            'columns' => $raw['columns'] ?? [],
            'rows' => $raw['rows'] ?? [],
        ];

        return $sections;
    }

    private function endOfDaySections(array $raw): array
    {
        $sections = [[
            'title' => 'Headline',
            'kpis' => collect($raw['kpis'] ?? [])->map(fn ($value, $label) => [
                'label' => ucwords(str_replace('_', ' ', $label)),
                'value' => is_numeric($value) ? round((float) $value, 2) : $value,
            ])->values()->all(),
            'columns' => [],
            'rows' => [],
        ]];

        $labels = [
            'shifts' => 'Shift Details',
            'sale_sessions' => 'Sale Session Details',
            'attendants' => 'Sales Attendants',
            'items_sold' => 'Items Sold',
            'stock_at_close' => 'Stock at End of Sale',
            'stock_added' => 'Stock Added on Date',
            'expenses' => 'Expenses',
            'incomes' => 'Incomes',
            'power' => 'Power Sources',
            'credit' => 'Credit & Receivables',
            'audit' => 'Audit & Approvals',
            'balances' => 'Balance',
        ];

        foreach ($labels as $key => $title) {
            if (! isset($raw[$key])) {
                continue;
            }
            $value = $raw[$key];
            if (is_array($value) && array_is_list($value)) {
                $sections[] = [
                    'title' => $title,
                    'kpis' => [],
                    'columns' => $value === [] ? [] : array_keys($value[0]),
                    'rows' => $value,
                ];
            } elseif (is_array($value)) {
                $sections[] = [
                    'title' => $title,
                    'kpis' => collect($value)->map(fn ($v, $label) => [
                        'label' => ucwords(str_replace('_', ' ', $label)),
                        'value' => is_numeric($v) ? round((float) $v, 2) : $v,
                    ])->values()->all(),
                    'columns' => [],
                    'rows' => [],
                ];
            }
        }

        if (! empty($raw['variance'])) {
            $sections[] = [
                'title' => 'Variance Report',
                'kpis' => collect($raw['variance'])->map(fn ($v, $label) => [
                    'label' => ucwords(str_replace('_', ' ', $label)),
                    'value' => is_numeric($v) ? round((float) $v, 2) : $v,
                ])->values()->all(),
                'columns' => [],
                'rows' => [],
            ];
        }

        return $sections;
    }

    private function hash(array $document): string
    {
        return hash('sha256', json_encode([
            $document['report_name'],
            $document['branch_name'],
            $document['period_from'],
            $document['period_to'],
            $document['sections'][0]['kpis'] ?? [],
        ]));
    }

    private function notifyGenerator(ReportRun $run, string $type, string $title, string $body): void
    {
        if ($run->generated_by === null) {
            return;
        }

        Notification::notify(
            (int) $run->generated_by,
            $type,
            $title,
            $body,
            ['report_run_id' => $run->id, 'reference' => $run->reference],
            $run->branch_id,
        );
    }
}
