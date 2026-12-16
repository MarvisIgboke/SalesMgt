<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\CustomerPayment;
use App\Models\CustomerSession;
use App\Models\Expense;
use App\Models\FinanceApproval;
use App\Models\Income;
use App\Models\Sale;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Models\StockAdjustment;
use App\Models\SupplierPayment;
use App\Models\User;
use Illuminate\Support\Carbon;

class StaffEodService
{
    /** Build every activity a staff member performed on a given day. */
    public function build(User $staff, string $date): array
    {
        $from = Carbon::parse($date)->startOfDay();
        $to = Carbon::parse($date)->endOfDay();
        $category = $this->category($staff);
        $business = $staff->business;
        $branch = $staff->branch_ids && count($staff->branch_ids) === 1
            ? \App\Models\Branch::query()->find($staff->branch_ids[0])
            : null;

        $day = fn ($query) => (clone $query)->whereBetween('created_at', [$from, $to]);

        $sales = $day(Sale::query()->where('user_id', $staff->id))->get();
        $sessions = $day(SaleSession::query()->where('user_id', $staff->id))->get();
        $shifts = $day(Shift::query()->where('user_id', $staff->id)->orWhere('closed_by', $staff->id))->get();
        $approvals = $day(FinanceApproval::query()->where('approver_id', $staff->id))->get();
        $requests = $day(FinanceApproval::query()->where('requested_by', $staff->id))->get();
        $incomes = $day(Income::query()->where('recorded_by', $staff->id)->orWhere('approved_by', $staff->id))->get();
        $expenses = $day(Expense::query()->where('submitted_by', $staff->id)->orWhere('approved_by', $staff->id))->get();
        $customerPayments = $day(CustomerPayment::query()->where('recorded_by', $staff->id)->orWhere('confirmed_by', $staff->id))->get();
        $supplierPayments = $day(SupplierPayment::query()->where('recorded_by', $staff->id)->orWhere('approved_by', $staff->id))->get();
        $adjustments = $day(StockAdjustment::query()->where('created_by', $staff->id)->orWhere('decided_by', $staff->id))->get();
        $customerSessions = $day(CustomerSession::query()->where('opened_by', $staff->id)->orWhere('closed_by', $staff->id))->get();
        $audit = $day(AuditLog::query()->where('user_id', $staff->id))->orderBy('created_at')->get();

        $sections = [];

        $sections[] = [
            'title' => 'Shift & Sale Session Activity',
            'kpis' => [
                ['label' => 'Shifts opened', 'value' => $shifts->where('user_id', $staff->id)->count()],
                ['label' => 'Shifts closed', 'value' => $shifts->where('closed_by', $staff->id)->count()],
                ['label' => 'Sale sessions opened', 'value' => $sessions->count()],
                ['label' => 'Sale sessions closed', 'value' => $sessions->whereNotNull('closed_at')->count()],
            ],
            'columns' => ['Reference', 'Type', 'Status', 'Opened', 'Closed'],
            'rows' => $shifts->map(fn (Shift $shift) => [
                'Reference' => $shift->reference,
                'Type' => 'Shift',
                'Status' => $shift->status,
                'Opened' => $shift->opened_at?->format('H:i'),
                'Closed' => $shift->closed_at?->format('H:i'),
            ])->concat($sessions->map(fn (SaleSession $session) => [
                'Reference' => $session->reference,
                'Type' => 'Sale session',
                'Status' => $session->status,
                'Opened' => $session->opened_at?->format('H:i'),
                'Closed' => $session->closed_at?->format('H:i'),
            ]))->values()->all(),
        ];

        $sections[] = [
            'title' => 'Sales Handled',
            'kpis' => [
                ['label' => 'Transactions', 'value' => $sales->count()],
                ['label' => 'Gross sales', 'value' => round((float) $sales->sum('total'), 2)],
                ['label' => 'Cash sales', 'value' => round((float) $sales->where('payment_status', 'paid')->sum('total'), 2)],
                ['label' => 'Credit sales', 'value' => round((float) $sales->where('payment_status', 'credit')->sum('total'), 2)],
                ['label' => 'Discounts given', 'value' => round((float) $sales->sum('discount_total'), 2)],
            ],
            'columns' => ['Reference', 'Time', 'Customer', 'Total', 'Status', 'Payment'],
            'rows' => $sales->map(fn (Sale $sale) => [
                'Reference' => $sale->reference,
                'Time' => $sale->created_at?->format('H:i'),
                'Customer' => $sale->customer?->name ?? 'Walk-in',
                'Total' => round((float) $sale->total, 2),
                'Status' => $sale->status,
                'Payment' => $sale->payment_status,
            ])->values()->all(),
        ];

        if ($category === 'finance') {
            $sections[] = [
                'title' => 'Finance Decisions',
                'kpis' => [
                    ['label' => 'Approvals decided', 'value' => $approvals->count()],
                    ['label' => 'Approved', 'value' => $approvals->where('status', 'approved')->count()],
                    ['label' => 'Rejected', 'value' => $approvals->where('status', 'rejected')->count()],
                    ['label' => 'Income approved', 'value' => round((float) $incomes->where('status', 'approved')->sum('amount'), 2)],
                    ['label' => 'Expense approved', 'value' => round((float) $expenses->where('status', 'approved')->sum('amount'), 2)],
                ],
                'columns' => ['Reference', 'Kind', 'Decision', 'When'],
                'rows' => $approvals->map(fn (FinanceApproval $approval) => [
                    'Reference' => $approval->subject_type.' #'.$approval->subject_id,
                    'Kind' => $approval->kind,
                    'Decision' => $approval->status,
                    'When' => $approval->decided_at?->format('H:i') ?? '—',
                ])->values()->all(),
            ];
        }

        $sections[] = [
            'title' => 'Money Movements',
            'kpis' => [
                ['label' => 'Payments recorded', 'value' => $customerPayments->count()],
                ['label' => 'Customer payments', 'value' => round((float) $customerPayments->sum('amount'), 2)],
                ['label' => 'Supplier payments', 'value' => round((float) $supplierPayments->sum('amount'), 2)],
            ],
            'columns' => ['Reference', 'Type', 'Amount', 'Method', 'Status'],
            'rows' => $customerPayments->map(fn (CustomerPayment $payment) => [
                'Reference' => $payment->reference,
                'Type' => 'Customer receipt',
                'Amount' => round((float) $payment->amount, 2),
                'Method' => $payment->method,
                'Status' => $payment->status,
            ])->concat($supplierPayments->map(fn (SupplierPayment $payment) => [
                'Reference' => $payment->reference,
                'Type' => 'Supplier payment',
                'Amount' => round((float) $payment->amount, 2),
                'Method' => $payment->method,
                'Status' => $payment->status,
            ]))->values()->all(),
        ];

        $sections[] = [
            'title' => 'Stock, Customers & Approvals',
            'kpis' => [
                ['label' => 'Stock adjustments', 'value' => $adjustments->count()],
                ['label' => 'Customer sessions', 'value' => $customerSessions->count()],
                ['label' => 'Requests submitted', 'value' => $requests->count()],
                ['label' => 'Incomes touched', 'value' => $incomes->count()],
                ['label' => 'Expenses touched', 'value' => $expenses->count()],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $adjustments->map(fn (StockAdjustment $item) => [
                'Reference' => 'ADJ-'.$item->id,
                'Activity' => 'Stock adjustment',
                'Detail' => $item->reason ?? '—',
                'Time' => $item->created_at?->format('H:i'),
            ])->concat($customerSessions->map(fn (CustomerSession $item) => [
                'Reference' => $item->reference,
                'Activity' => 'Customer session',
                'Detail' => $item->status,
                'Time' => $item->opened_at?->format('H:i'),
            ]))->values()->all(),
        ];

        $sections[] = [
            'title' => 'Activity Log',
            'kpis' => [
                ['label' => 'Actions logged', 'value' => $audit->count()],
                ['label' => 'First activity', 'value' => $audit->first()?->created_at?->format('H:i') ?? '—'],
                ['label' => 'Last activity', 'value' => $audit->last()?->created_at?->format('H:i') ?? '—'],
            ],
            'columns' => ['Time', 'Action', 'Entity', 'Reference'],
            'rows' => $audit->map(fn (AuditLog $entry) => [
                'Time' => $entry->created_at?->format('H:i'),
                'Action' => $entry->action,
                'Entity' => $entry->entity_type,
                'Reference' => (string) $entry->entity_id,
            ])->values()->all(),
        ];

        $document = [
            'document_name' => 'Personal End of Day Report',
            'reference' => 'PEOD-'.$date.'-'.strtoupper(substr(preg_replace('/[^a-z]/i', '', $staff->name) ?: 'STAFF', 0, 4)).'-'.$staff->id,
            'business_name' => $business?->name,
            'business_address' => $business?->address,
            'business_phone' => $business?->phone,
            'business_email' => $business?->email,
            'branch_name' => $branch?->name ?? 'All branches',
            'staff_name' => $staff->name,
            'staff_position' => $staff->roles->first()?->name ?? 'Staff',
            'role_category' => $category,
            'report_date' => $date,
            'generated_at' => now()->toIso8601String(),
            'sections' => $sections,
        ];

        $document['audit_hash'] = hash('sha256', json_encode([
            $document['staff_name'],
            $document['report_date'],
            $document['role_category'],
            $sections[0]['kpis'],
            $sections[1]['kpis'],
        ]));

        return $document;
    }

    private function category(User $staff): string
    {
        $roles = $staff->roles->pluck('name')->all();

        foreach (['Finance Officer', 'Financial Auditor', 'Auditor'] as $role) {
            if (in_array($role, $roles, true)) {
                return 'finance';
            }
        }
        if (in_array('Store Manager', $roles, true)) {
            return 'manager';
        }
        if (in_array('Sales Representative', $roles, true)) {
            return 'rep';
        }

        return 'other';
    }
}
