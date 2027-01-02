<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\AttendanceTimePlan;
use App\Models\AttendanceTimePlanAssignment;
use App\Models\BankReconciliation;
use App\Models\CustomerPayment;
use App\Models\CustomerSession;
use App\Models\Expense;
use App\Models\FinanceApproval;
use App\Models\FinancialAudit;
use App\Models\FinancialAuditLine;
use App\Models\FixedAsset;
use App\Models\GoodsReceipt;
use App\Models\HrAttendance;
use App\Models\HrDocument;
use App\Models\HrLeaveRequest;
use App\Models\HrPayrollRun;
use App\Models\Income;
use App\Models\JournalEntry;
use App\Models\Payment;
use App\Models\PettyCashTransaction;
use App\Models\PurchaseOrder;
use App\Models\PurchaseRequisition;
use App\Models\Refund;
use App\Models\RiskFlag;
use App\Models\Sale;
use App\Models\SaleSession;
use App\Models\SaleSessionStockCount;
use App\Models\Shift;
use App\Models\ShiftCashMovement;
use App\Models\StaffAnnouncement;
use App\Models\StaffComment;
use App\Models\StaffDocument;
use App\Models\StaffQuery;
use App\Models\StaffTask;
use App\Models\StockAdjustment;
use App\Models\StockTransfer;
use App\Models\SupplierPayment;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/** Build a role-specific End of Day report from the activity a staff member performed on a day. */
class StaffEodService
{
    public function build(User $staff, string $date): array
    {
        $ctx = new StaffEodContext($staff, $date);
        $category = $this->profile($staff);
        $sections = $this->sections($ctx, $category);
        $business = $staff->business;
        $branch = count($ctx->branchIds) === 1
            ? \App\Models\Branch::query()->find($ctx->branchIds[0])
            : null;

        $document = [
            'document_name' => $this->reportTitle($category),
            'reference' => 'PEOD-'.$date.'-'.strtoupper(substr(preg_replace('/[^a-z]/i', '', $staff->name) ?: 'STAFF', 0, 4)).'-'.$staff->id,
            'business_name' => $business?->name,
            'business_address' => $business?->address,
            'business_phone' => $business?->phone,
            'business_email' => $business?->email,
            'branch_name' => $branch?->name ?? ($ctx->branchIds === [] ? 'All branches' : 'Multiple branches'),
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
            $sections[0]['kpis'] ?? [],
            $sections[1]['kpis'] ?? [],
        ]));

        return $document;
    }

    private function profile(User $staff): string
    {
        $roles = $staff->roles->pluck('name')->all();

        foreach (['Super Admin', 'Business Admin'] as $role) {
            if (in_array($role, $roles, true)) {
                return 'admin';
            }
        }
        if (in_array('Finance Officer', $roles, true)) {
            return 'finance';
        }
        if (in_array('HR Officer', $roles, true)) {
            return 'hr';
        }
        foreach (['Auditor', 'Financial Auditor'] as $role) {
            if (in_array($role, $roles, true)) {
                return 'audit';
            }
        }
        foreach (['Inventory Officer', 'Purchase Officer'] as $role) {
            if (in_array($role, $roles, true)) {
                return 'inventory';
            }
        }
        foreach (['Store Manager', 'Branch Manager', 'Supervisor'] as $role) {
            if (in_array($role, $roles, true)) {
                return 'manager';
            }
        }
        if (in_array('Sales Representative', $roles, true)) {
            return 'rep';
        }

        return 'other';
    }

    private function reportTitle(string $category): string
    {
        return match ($category) {
            'rep' => 'Sales Representative End of Day Report',
            'manager' => 'Store / Branch Manager End of Day Report',
            'inventory' => 'Inventory & Purchasing End of Day Report',
            'finance' => 'Finance End of Day Report',
            'hr' => 'HR End of Day Report',
            'audit' => 'Audit End of Day Report',
            'admin' => 'Business Admin End of Day Report',
            default => 'Personal End of Day Report',
        };
    }

    /** @return array<int, array{title: string, kpis: array<int, array{label: string, value: mixed}>, columns: array<int, string>, rows: array<int, array<string, mixed>>}> */
    private function sections(StaffEodContext $ctx, string $category): array
    {
        return match ($category) {
            'rep' => [
                $this->shiftSessionSection($ctx, false),
                $this->salesSection($ctx, false),
                $this->cashTenderSection($ctx),
                $this->customerDepositsSection($ctx),
                $this->stockVaultRequestsSection($ctx),
                $this->myAttendanceSection($ctx),
                $this->myTasksSection($ctx),
                $this->activityLogSection($ctx, false),
            ],
            'manager' => [
                $this->shiftSessionSection($ctx, true, 'Shift & Sale Session Oversight'),
                $this->salesSection($ctx, true, 'Branch Sales Summary'),
                $this->cashVaultMovementsSection($ctx),
                $this->storeOperationsSection($ctx, true),
                $this->expensesIncomeSection($ctx, false, 'Expenses & Income Submitted'),
                $this->teamAttendanceLeaveSection($ctx, 'Team Attendance & Leave'),
                $this->activityLogSection($ctx, true),
            ],
            'inventory' => [
                $this->purchasingSection($ctx),
                $this->stockVaultActivitySection($ctx),
                $this->storeOperationsSection($ctx, false),
                $this->expensesIncomeSection($ctx, false, 'Expenses Submitted'),
                $this->activityLogSection($ctx, false),
            ],
            'finance' => [
                $this->financeDecisionsSection($ctx),
                $this->moneyMovementsSection($ctx),
                $this->incomeExpenseLedgerSection($ctx),
                $this->payrollSection($ctx, false),
                $this->accountingReconciliationSection($ctx),
                $this->activityLogSection($ctx, false),
            ],
            'hr' => [
                $this->staffRosterSection($ctx),
                $this->timePlansSection($ctx),
                $this->teamAttendanceLeaveSection($ctx, 'Attendance & Time Plans'),
                $this->leaveSection($ctx, true),
                $this->payrollSection($ctx, true),
                $this->staffDocumentsEngagementSection($ctx),
                $this->activityLogSection($ctx, true),
            ],
            'audit' => [
                $this->auditFindingsSection($ctx),
                $this->reviewCoverageSection($ctx),
                $this->complianceExceptionsSection($ctx),
                $this->activityLogSection($ctx, true),
            ],
            'admin' => [
                $this->executiveOverviewSection($ctx),
                $this->branchRepPerformanceSection($ctx),
                $this->approvalsDecisionsSection($ctx),
                $this->exceptionsVariancesSection($ctx),
                $this->systemSettingsSection($ctx),
                $this->activityLogSection($ctx, true),
            ],
            default => [
                $this->shiftSessionSection($ctx, false),
                $this->salesSection($ctx, false),
                $this->myAttendanceSection($ctx),
                $this->myTasksSection($ctx),
                $this->activityLogSection($ctx, false),
            ],
        };
    }

    /* ------------------------------------------------------------------ *
     * Shared building blocks
     * ------------------------------------------------------------------ */

    private function shiftSessionSection(StaffEodContext $ctx, bool $team, string $title = 'Shift & Sale Session Activity'): array
    {
        $id = $ctx->staff->id;
        $shifts = $team
            ? $ctx->day('team_shifts', Shift::class, fn ($q) => $ctx->branchScope($q)->with('user'))
            : $ctx->day('own_shifts', Shift::class, fn ($q) => $q->where('user_id', $id)->orWhere('closed_by', $id));
        $sessions = $team
            ? $ctx->day('team_sessions', SaleSession::class, fn ($q) => $ctx->branchScope($q)->with('user'))
            : $ctx->day('own_sessions', SaleSession::class, fn ($q) => $q->where('user_id', $id)->orWhere('closed_by', $id));

        $columns = ['Reference', 'Type', ...($team ? ['Staff'] : []), 'Status', 'Opened', 'Closed', 'Expected cash'];
        $rows = $shifts->map(fn (Shift $s) => [
            'Reference' => $s->reference,
            'Type' => 'Shift',
            ...($team ? ['Staff' => $s->user?->name ?? 'Staff'] : []),
            'Status' => $s->status,
            'Opened' => $ctx->time($s->opened_at),
            'Closed' => $ctx->time($s->closed_at),
            'Expected cash' => $ctx->money($s->expected_cash),
        ])->concat($sessions->map(fn (SaleSession $s) => [
            'Reference' => $s->reference,
            'Type' => 'Sale session',
            ...($team ? ['Staff' => $s->user?->name ?? 'Staff'] : []),
            'Status' => $s->status,
            'Opened' => $ctx->time($s->opened_at),
            'Closed' => $ctx->time($s->closed_at),
            'Expected cash' => $ctx->money($s->expected_cash),
        ]))->values()->all();

        return [
            'title' => $title,
            'kpis' => [
                ['label' => 'Shifts opened', 'value' => $shifts->where('user_id', $id)->count()],
                ['label' => 'Shifts closed', 'value' => $shifts->where('closed_by', $id)->count()],
                ['label' => 'Sale sessions opened', 'value' => $sessions->where('user_id', $id)->count()],
                ['label' => 'Sale sessions closed', 'value' => $sessions->whereNotNull('closed_at')->count()],
                ['label' => 'Expected cash', 'value' => $ctx->money($shifts->sum('expected_cash') + $sessions->sum('expected_cash'))],
            ],
            'columns' => $columns,
            'rows' => $rows,
        ];
    }

    private function salesSection(StaffEodContext $ctx, bool $team, string $title = 'Sales Handled'): array
    {
        $id = $ctx->staff->id;
        $sales = $team
            ? $ctx->day('team_sales', Sale::class, fn ($q) => $ctx->branchScope($q)->with(['customer', 'user']))
            : $ctx->day('own_sales', Sale::class, fn ($q) => $q->where('user_id', $id)->with('customer'));
        $refunds = $team
            ? $ctx->day('team_refunds', Refund::class, fn ($q) => $ctx->branchScope($q))
            : $ctx->day('own_refunds', Refund::class, fn ($q) => $q->where('created_by', $id));

        return [
            'title' => $title,
            'kpis' => [
                ['label' => 'Transactions', 'value' => $sales->count()],
                ['label' => 'Gross sales', 'value' => $ctx->money($sales->sum('total'))],
                ['label' => 'Cash sales', 'value' => $ctx->money($sales->where('payment_status', 'paid')->sum('total'))],
                ['label' => 'Credit sales', 'value' => $ctx->money($sales->where('payment_status', 'credit')->sum('total'))],
                ['label' => 'Discounts given', 'value' => $ctx->money($sales->sum('discount_total'))],
                ['label' => 'Refunds', 'value' => $ctx->money($refunds->sum('total'))],
            ],
            'columns' => ['Reference', ...($team ? ['Staff'] : []), 'Time', 'Customer', 'Total', 'Status', 'Payment'],
            'rows' => $sales->map(fn (Sale $sale) => [
                'Reference' => $sale->reference,
                ...($team ? ['Staff' => $sale->user?->name ?? 'Staff'] : []),
                'Time' => $ctx->time($sale->created_at),
                'Customer' => $sale->customer?->name ?? 'Walk-in',
                'Total' => $ctx->money($sale->total),
                'Status' => $sale->status,
                'Payment' => $sale->payment_status,
            ])->values()->all(),
        ];
    }

    private function activityLogSection(StaffEodContext $ctx, bool $team, string $title = 'Activity Log'): array
    {
        $audit = $team
            ? $ctx->day('team_audit', AuditLog::class, fn ($q) => $ctx->branchScope($q)->with('user'))
            : $ctx->day('own_audit', AuditLog::class, fn ($q) => $q->where('user_id', $ctx->staff->id));

        return [
            'title' => $title,
            'kpis' => [
                ['label' => 'Actions logged', 'value' => $audit->count()],
                ['label' => 'First activity', 'value' => $ctx->time($audit->first()?->created_at)],
                ['label' => 'Last activity', 'value' => $ctx->time($audit->last()?->created_at)],
            ],
            'columns' => ['Time', ...($team ? ['Staff'] : []), 'Action', 'Entity', 'Reference'],
            'rows' => $audit->map(fn (AuditLog $entry) => [
                'Time' => $ctx->time($entry->created_at),
                ...($team ? ['Staff' => $entry->user?->name ?? 'Staff'] : []),
                'Action' => $entry->action,
                'Entity' => $entry->entity_type,
                'Reference' => (string) $entry->entity_id,
            ])->values()->all(),
        ];
    }

    private function moneyMovementsSection(StaffEodContext $ctx, bool $team = false): array
    {
        $id = $ctx->staff->id;
        $customer = $ctx->day('customer_payments'.($team ? '_team' : ''), CustomerPayment::class, function ($q) use ($id, $team, $ctx): void {
            if ($team) {
                $ctx->branchScope($q);
            } else {
                $q->where('recorded_by', $id)->orWhere('confirmed_by', $id);
            }
        });
        $supplier = $ctx->day('supplier_payments'.($team ? '_team' : ''), SupplierPayment::class, function ($q) use ($id, $team, $ctx): void {
            if ($team) {
                $ctx->branchScope($q);
            } else {
                $q->where('recorded_by', $id)->orWhere('approved_by', $id);
            }
        });

        return [
            'title' => 'Money Movements',
            'kpis' => [
                ['label' => 'Payments recorded', 'value' => $customer->count() + $supplier->count()],
                ['label' => 'Customer payments', 'value' => $ctx->money($customer->sum('amount'))],
                ['label' => 'Supplier payments', 'value' => $ctx->money($supplier->sum('amount'))],
            ],
            'columns' => ['Reference', 'Type', 'Amount', 'Method', 'Status'],
            'rows' => $customer->map(fn (CustomerPayment $p) => [
                'Reference' => $p->reference, 'Type' => 'Customer receipt',
                'Amount' => $ctx->money($p->amount), 'Method' => $p->method, 'Status' => $p->status,
            ])->concat($supplier->map(fn (SupplierPayment $p) => [
                'Reference' => $p->reference, 'Type' => 'Supplier payment',
                'Amount' => $ctx->money($p->amount), 'Method' => $p->method, 'Status' => $p->status,
            ]))->values()->all(),
        ];
    }

    private function ownIncomes(StaffEodContext $ctx): Collection
    {
        $id = $ctx->staff->id;

        return $ctx->day('own_incomes', Income::class, fn ($q) => $q->where('recorded_by', $id)->orWhere('approved_by', $id));
    }

    private function ownExpenses(StaffEodContext $ctx): Collection
    {
        $id = $ctx->staff->id;

        return $ctx->day('own_expenses', Expense::class, fn ($q) => $q->where('submitted_by', $id)->orWhere('approved_by', $id));
    }

    private function ownAdjustments(StaffEodContext $ctx): Collection
    {
        $id = $ctx->staff->id;

        return $ctx->day('own_adjustments', StockAdjustment::class, fn ($q) => $q->where('created_by', $id)->orWhere('decided_by', $id));
    }

    private function ownApprovals(StaffEodContext $ctx): Collection
    {
        return $ctx->day('own_approvals', FinanceApproval::class, fn ($q) => $q->where('approver_id', $ctx->staff->id));
    }

    /* ------------------------------------------------------------------ *
     * Sales Representative
     * ------------------------------------------------------------------ */

    private function cashTenderSection(StaffEodContext $ctx): array
    {
        $id = $ctx->staff->id;
        $payments = $ctx->day('own_tender_payments', Payment::class, fn ($q) => $q->where('created_by', $id)->orWhere('confirmed_by', $id));
        $refunds = $ctx->money($ctx->day('own_refunds', Refund::class, fn ($q) => $q->where('created_by', $id))->sum('total'));
        $movements = $ctx->day('own_cash_movements', ShiftCashMovement::class, fn ($q) => $q->where('created_by', $id));
        $sessions = $ctx->day('own_sessions', SaleSession::class, fn ($q) => $q->where('user_id', $id)->orWhere('closed_by', $id));

        return [
            'title' => 'Cash & Tender Reconciliation',
            'kpis' => [
                ['label' => 'Cash tenders', 'value' => $ctx->money($payments->where('method', 'cash')->sum('amount'))],
                ['label' => 'Digital tenders', 'value' => $ctx->money($payments->where('method', '!=', 'cash')->sum('amount'))],
                ['label' => 'Refunds', 'value' => $refunds],
                ['label' => 'Drops / payouts', 'value' => $ctx->money($movements->sum('amount'))],
                ['label' => 'Session variance', 'value' => $ctx->money($sessions->sum('variance'))],
            ],
            'columns' => ['Reference', 'Type', 'Method', 'Amount', 'Time'],
            'rows' => $payments->map(fn (Payment $p) => [
                'Reference' => $p->reference, 'Type' => 'Tender', 'Method' => $p->method,
                'Amount' => $ctx->money($p->amount), 'Time' => $ctx->time($p->created_at),
            ])->concat($movements->map(fn (ShiftCashMovement $m) => [
                'Reference' => $m->reference, 'Type' => $m->type, 'Method' => 'Cash',
                'Amount' => $ctx->money($m->amount), 'Time' => $ctx->time($m->created_at),
            ]))->values()->all(),
        ];
    }

    private function customerDepositsSection(StaffEodContext $ctx): array
    {
        $id = $ctx->staff->id;
        $sessions = $ctx->day('own_customer_sessions', CustomerSession::class, fn ($q) => $q->where('opened_by', $id)->orWhere('closed_by', $id));
        $payments = $ctx->day('own_tender_payments', Payment::class, fn ($q) => $q->where('created_by', $id)->orWhere('confirmed_by', $id))
            ->filter(fn (Payment $p) => $p->customer_deposit_id !== null);

        return [
            'title' => 'Customer Deposits & Sessions',
            'kpis' => [
                ['label' => 'Customer sessions', 'value' => $sessions->count()],
                ['label' => 'Deposit payments', 'value' => $payments->count()],
                ['label' => 'Deposit applied', 'value' => $ctx->money($payments->sum('amount'))],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $sessions->map(fn (CustomerSession $s) => [
                'Reference' => $s->reference, 'Activity' => 'Customer session',
                'Detail' => $s->status, 'Time' => $ctx->time($s->opened_at),
            ])->concat($payments->map(fn (Payment $p) => [
                'Reference' => $p->reference, 'Activity' => 'Deposit payment',
                'Detail' => $p->method, 'Time' => $ctx->time($p->created_at),
            ]))->values()->all(),
        ];
    }

    private function stockVaultRequestsSection(StaffEodContext $ctx): array
    {
        $id = $ctx->staff->id;
        $requisitions = $ctx->day('own_requisitions', PurchaseRequisition::class, fn ($q) => $q->where('requested_by', $id));
        $transfers = $ctx->day('own_transfers', StockTransfer::class, fn ($q) => $q->where('created_by', $id));
        $adjustments = $this->ownAdjustments($ctx);

        return [
            'title' => 'Stock / Vault Requests',
            'kpis' => [
                ['label' => 'Store requests', 'value' => $requisitions->count()],
                ['label' => 'Vault transfers', 'value' => $transfers->count()],
                ['label' => 'Stock adjustments', 'value' => $adjustments->count()],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $requisitions->map(fn (PurchaseRequisition $r) => [
                'Reference' => 'REQ-'.$r->id, 'Activity' => 'Store requisition',
                'Detail' => $r->status, 'Time' => $ctx->time($r->created_at),
            ])->concat($transfers->map(fn (StockTransfer $t) => [
                'Reference' => $t->reference, 'Activity' => 'Vault transfer',
                'Detail' => $t->status, 'Time' => $ctx->time($t->created_at),
            ]))->concat($adjustments->map(fn (StockAdjustment $a) => [
                'Reference' => 'ADJ-'.$a->id, 'Activity' => 'Stock adjustment',
                'Detail' => $a->reason ?? '—', 'Time' => $ctx->time($a->created_at),
            ]))->values()->all(),
        ];
    }

    private function myAttendanceSection(StaffEodContext $ctx, string $title = 'My Attendance'): array
    {
        $rows = $ctx->day('own_attendance', HrAttendance::class, fn ($q) => $q->where('user_id', $ctx->staff->id)->where('date', $ctx->from->toDateString()));

        return [
            'title' => $title,
            'kpis' => [
                ['label' => 'Clock in', 'value' => $ctx->time($rows->first()?->check_in)],
                ['label' => 'Clock out', 'value' => $ctx->time($rows->last()?->check_out)],
                ['label' => 'Hours worked', 'value' => $ctx->money($rows->sum('hours'))],
                ['label' => 'Late punches', 'value' => $rows->filter(fn (HrAttendance $a) => (bool) $a->is_late)->count()],
                ['label' => 'Early outs', 'value' => $rows->filter(fn (HrAttendance $a) => (bool) $a->is_early_out)->count()],
            ],
            'columns' => ['Date', 'Clock in', 'Clock out', 'Hours', 'Status'],
            'rows' => $rows->map(fn (HrAttendance $a) => [
                'Date' => $a->date?->format('Y-m-d') ?? '—',
                'Clock in' => $ctx->time($a->check_in),
                'Clock out' => $ctx->time($a->check_out),
                'Hours' => $ctx->money($a->hours),
                'Status' => $a->is_late ? 'Late' : ($a->is_early_out ? 'Early out' : 'On time'),
            ])->values()->all(),
        ];
    }

    private function myTasksSection(StaffEodContext $ctx): array
    {
        $id = $ctx->staff->id;
        $tasks = $ctx->day('own_tasks', StaffTask::class, fn ($q) => $q->where('staff_id', $id));
        $documents = $ctx->day('own_documents', StaffDocument::class, fn ($q) => $q->where('uploaded_by', $id));
        $queries = $ctx->day('own_queries', StaffQuery::class, fn ($q) => $q->where('created_by', $id));
        $comments = $ctx->day('own_comments', StaffComment::class, fn ($q) => $q->where('staff_id', $id)->orWhere('responded_by', $id));

        return [
            'title' => 'My Tasks / EOD Notes',
            'kpis' => [
                ['label' => 'Tasks', 'value' => $tasks->count()],
                ['label' => 'Submitted', 'value' => $tasks->whereNotNull('submitted_at')->count()],
                ['label' => 'Documents uploaded', 'value' => $documents->count()],
                ['label' => 'Queries / comments', 'value' => $queries->count() + $comments->count()],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $tasks->map(fn (StaffTask $t) => [
                'Reference' => 'TSK-'.$t->id, 'Activity' => 'Task',
                'Detail' => $t->title.' ('.$t->status.')', 'Time' => $ctx->time($t->submitted_at ?? $t->created_at),
            ])->concat($documents->map(fn (StaffDocument $d) => [
                'Reference' => 'DOC-'.$d->id, 'Activity' => 'Document',
                'Detail' => $d->title, 'Time' => $ctx->time($d->created_at),
            ]))->concat($queries->map(fn (StaffQuery $q) => [
                'Reference' => 'QRY-'.$q->id, 'Activity' => 'Query',
                'Detail' => $q->title, 'Time' => $ctx->time($q->created_at),
            ]))->concat($comments->map(fn (StaffComment $c) => [
                'Reference' => 'CMT-'.$c->id, 'Activity' => 'Comment',
                'Detail' => $c->title ?? $c->body, 'Time' => $ctx->time($c->created_at),
            ]))->values()->all(),
        ];
    }

    /* ------------------------------------------------------------------ *
     * Store Manager / Branch Manager
     * ------------------------------------------------------------------ */

    private function cashVaultMovementsSection(StaffEodContext $ctx): array
    {
        $movements = $ctx->day('team_cash_movements', ShiftCashMovement::class, fn ($q) => $ctx->branchScope($q)->with('creator'));
        $transfers = $ctx->day('team_transfers', StockTransfer::class, fn ($q) => $q->where('created_by', $ctx->staff->id)->orWhereIn('source_branch_id', $ctx->branchIds)->orWhereIn('destination_branch_id', $ctx->branchIds));

        return [
            'title' => 'Cash & Vault Movements',
            'kpis' => [
                ['label' => 'Cash drops', 'value' => $ctx->money($movements->where('type', 'drop')->sum('amount'))],
                ['label' => 'Paid outs', 'value' => $ctx->money($movements->where('type', 'payout')->sum('amount'))],
                ['label' => 'Vault transfers', 'value' => $transfers->count()],
            ],
            'columns' => ['Reference', 'Type', 'Amount', 'Time'],
            'rows' => $movements->map(fn (ShiftCashMovement $m) => [
                'Reference' => $m->reference, 'Type' => 'Cash '.$m->type,
                'Amount' => $ctx->money($m->amount), 'Time' => $ctx->time($m->created_at),
            ])->concat($transfers->map(fn (StockTransfer $t) => [
                'Reference' => $t->reference, 'Type' => 'Vault transfer ('.$t->status.')',
                'Amount' => $t->status, 'Time' => $ctx->time($t->created_at),
            ]))->values()->all(),
        ];
    }

    private function expensesIncomeSection(StaffEodContext $ctx, bool $team, string $title): array
    {
        $id = $ctx->staff->id;
        $expenses = $ctx->day('own_expenses'.($team ? '_team' : ''), Expense::class, function ($q) use ($id, $team, $ctx): void {
            if ($team) {
                $ctx->branchScope($q);
            } else {
                $q->where('submitted_by', $id)->orWhere('approved_by', $id);
            }
        });
        $incomes = $ctx->day('own_incomes'.($team ? '_team' : ''), Income::class, function ($q) use ($id, $team, $ctx): void {
            if ($team) {
                $ctx->branchScope($q);
            } else {
                $q->where('recorded_by', $id)->orWhere('approved_by', $id);
            }
        });

        return [
            'title' => $title,
            'kpis' => [
                ['label' => 'Expenses submitted', 'value' => $ctx->money($expenses->sum('amount'))],
                ['label' => 'Expenses approved', 'value' => $ctx->money($expenses->where('status', 'approved')->sum('amount'))],
                ['label' => 'Income recorded', 'value' => $ctx->money($incomes->sum('amount'))],
            ],
            'columns' => ['Reference', 'Type', 'Description', 'Amount', 'Status'],
            'rows' => $expenses->map(fn (Expense $e) => [
                'Reference' => $e->reference, 'Type' => 'Expense', 'Description' => $e->description,
                'Amount' => $ctx->money($e->amount), 'Status' => $e->status,
            ])->concat($incomes->map(fn (Income $i) => [
                'Reference' => $i->reference, 'Type' => 'Income', 'Description' => $i->description ?? $i->source,
                'Amount' => $ctx->money($i->amount), 'Status' => $i->status,
            ]))->values()->all(),
        ];
    }

    private function teamAttendanceLeaveSection(StaffEodContext $ctx, string $title): array
    {
        $ids = $ctx->teamUserIds();
        $attendance = $ctx->day('team_attendance', HrAttendance::class, fn ($q) => $q->whereIn('user_id', $ids)->with('user'))
            ->filter(fn (HrAttendance $a) => $a->date?->toDateString() === $ctx->from->toDateString());
        $leave = $ctx->day('team_leave', HrLeaveRequest::class, fn ($q) => $q->whereIn('user_id', $ids)->with('user'));

        return [
            'title' => $title,
            'kpis' => [
                ['label' => 'Punches recorded', 'value' => $attendance->count()],
                ['label' => 'Hours worked', 'value' => $ctx->money($attendance->sum('hours'))],
                ['label' => 'Late punches', 'value' => $attendance->filter(fn (HrAttendance $a) => (bool) $a->is_late)->count()],
                ['label' => 'Early outs', 'value' => $attendance->filter(fn (HrAttendance $a) => (bool) $a->is_early_out)->count()],
                ['label' => 'Leave requests', 'value' => $leave->count()],
            ],
            'columns' => ['Staff', 'Activity', 'Detail', 'Time'],
            'rows' => $attendance->map(fn (HrAttendance $a) => [
                'Staff' => $a->user?->name ?? 'Staff', 'Activity' => 'Attendance',
                'Detail' => $ctx->time($a->check_in).' – '.$ctx->time($a->check_out).' · '.$ctx->money($a->hours).'h'.($a->is_late ? ' · Late' : ''),
                'Time' => $ctx->time($a->check_in),
            ])->concat($leave->map(fn (HrLeaveRequest $l) => [
                'Staff' => $l->user?->name ?? 'Staff', 'Activity' => 'Leave ('.$l->status.')',
                'Detail' => $l->from_date?->format('Y-m-d').' → '.$l->to_date?->format('Y-m-d'),
                'Time' => $ctx->time($l->created_at),
            ]))->values()->all(),
        ];
    }

    /* ------------------------------------------------------------------ *
     * Inventory / Purchase Officer
     * ------------------------------------------------------------------ */

    private function purchasingSection(StaffEodContext $ctx): array
    {
        $id = $ctx->staff->id;
        $orders = $ctx->day('own_purchase_orders', PurchaseOrder::class, fn ($q) => $q->where('created_by', $id)->orWhere('approved_by', $id)->orWhere('store_approved_by', $id));
        $receipts = $ctx->day('own_goods_receipts', GoodsReceipt::class, fn ($q) => $q->where('created_by', $id));
        $requisitions = $ctx->day('own_requisitions', PurchaseRequisition::class, fn ($q) => $q->where('requested_by', $id)->orWhere('decided_by', $id));

        return [
            'title' => 'Purchasing',
            'kpis' => [
                ['label' => 'Purchase orders', 'value' => $orders->count()],
                ['label' => 'Order value', 'value' => $ctx->money($orders->sum('total'))],
                ['label' => 'Goods receipts', 'value' => $receipts->count()],
                ['label' => 'Requisitions', 'value' => $requisitions->count()],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $orders->map(fn (PurchaseOrder $o) => [
                'Reference' => $o->reference, 'Activity' => 'Purchase order ('.$o->status.')',
                'Detail' => $ctx->money($o->total), 'Time' => $ctx->time($o->created_at),
            ])->concat($receipts->map(fn (GoodsReceipt $g) => [
                'Reference' => $g->reference, 'Activity' => 'Goods receipt',
                'Detail' => 'PO #'.$g->purchase_order_id, 'Time' => $ctx->time($g->created_at),
            ]))->concat($requisitions->map(fn (PurchaseRequisition $r) => [
                'Reference' => 'REQ-'.$r->id, 'Activity' => 'Requisition ('.$r->status.')',
                'Detail' => $r->notes ?? '—', 'Time' => $ctx->time($r->created_at),
            ]))->values()->all(),
        ];
    }

    private function stockVaultActivitySection(StaffEodContext $ctx): array
    {
        $adjustments = $this->ownAdjustments($ctx);
        $transfers = $ctx->day('own_transfers', StockTransfer::class, fn ($q) => $q->where('created_by', $ctx->staff->id));
        $counts = $ctx->day('own_stock_counts', SaleSessionStockCount::class, fn ($q) => $q->where('confirmed_by', $ctx->staff->id)->orWhere('adjustments_posted_by', $ctx->staff->id));

        return [
            'title' => 'Stock & Vault Activity',
            'kpis' => [
                ['label' => 'Stock adjustments', 'value' => $adjustments->count()],
                ['label' => 'Vault transfers', 'value' => $transfers->count()],
                ['label' => 'Stock counts', 'value' => $counts->count()],
                ['label' => 'Stock variance', 'value' => $ctx->money($counts->sum('variance_value_total'))],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $adjustments->map(fn (StockAdjustment $a) => [
                'Reference' => 'ADJ-'.$a->id, 'Activity' => 'Adjustment ('.$a->status.')',
                'Detail' => $a->reason ?? '—', 'Time' => $ctx->time($a->created_at),
            ])->concat($transfers->map(fn (StockTransfer $t) => [
                'Reference' => $t->reference, 'Activity' => 'Vault transfer ('.$t->status.')',
                'Detail' => 'Branch '.$t->source_branch_id.' → '.$t->destination_branch_id,
                'Time' => $ctx->time($t->created_at),
            ]))->concat($counts->map(fn (SaleSessionStockCount $c) => [
                'Reference' => $c->reference, 'Activity' => 'Stock count ('.$c->phase.')',
                'Detail' => 'Variance '.$c->variance_qty_total, 'Time' => $ctx->time($c->created_at),
            ]))->values()->all(),
        ];
    }

    private function storeOperationsSection(StaffEodContext $ctx, bool $team): array
    {
        $requisitions = $team
            ? $ctx->day('team_requisitions', PurchaseRequisition::class, fn ($q) => $ctx->branchScope($q))
            : $ctx->day('own_requisitions', PurchaseRequisition::class, fn ($q) => $q->where('requested_by', $ctx->staff->id)->orWhere('decided_by', $ctx->staff->id));
        $adjustments = $team
            ? $ctx->day('team_adjustments', StockAdjustment::class, fn ($q) => $ctx->branchScope($q))
            : $this->ownAdjustments($ctx);
        $counts = $team
            ? $ctx->day('team_stock_counts', SaleSessionStockCount::class, fn ($q) => $ctx->branchScope($q))
            : $ctx->day('own_stock_counts', SaleSessionStockCount::class, fn ($q) => $q->where('confirmed_by', $ctx->staff->id)->orWhere('adjustments_posted_by', $ctx->staff->id));

        return [
            'title' => 'Store Operations',
            'kpis' => [
                ['label' => 'Requisitions', 'value' => $requisitions->count()],
                ['label' => 'Stock adjustments', 'value' => $adjustments->count()],
                ['label' => 'Stock counts', 'value' => $counts->count()],
                ['label' => 'Count discrepancies', 'value' => (int) $counts->sum('discrepancy_count')],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $requisitions->map(fn (PurchaseRequisition $r) => [
                'Reference' => 'REQ-'.$r->id, 'Activity' => 'Requisition ('.$r->status.')',
                'Detail' => $r->notes ?? '—', 'Time' => $ctx->time($r->created_at),
            ])->concat($adjustments->map(fn (StockAdjustment $a) => [
                'Reference' => 'ADJ-'.$a->id, 'Activity' => 'Adjustment ('.$a->status.')',
                'Detail' => $a->reason ?? '—', 'Time' => $ctx->time($a->created_at),
            ]))->concat($counts->map(fn (SaleSessionStockCount $c) => [
                'Reference' => $c->reference, 'Activity' => 'Stock count ('.$c->phase.')',
                'Detail' => $c->department_name.' · Variance '.$c->variance_qty_total,
                'Time' => $ctx->time($c->created_at),
            ]))->values()->all(),
        ];
    }

    /* ------------------------------------------------------------------ *
     * Finance Officer
     * ------------------------------------------------------------------ */

    private function financeDecisionsSection(StaffEodContext $ctx): array
    {
        $approvals = $this->ownApprovals($ctx);
        $incomes = $this->ownIncomes($ctx);
        $expenses = $this->ownExpenses($ctx);

        return [
            'title' => 'Finance Decisions',
            'kpis' => [
                ['label' => 'Approvals decided', 'value' => $approvals->count()],
                ['label' => 'Approved', 'value' => $approvals->where('status', 'approved')->count()],
                ['label' => 'Rejected', 'value' => $approvals->where('status', 'rejected')->count()],
                ['label' => 'Income approved', 'value' => $ctx->money($incomes->where('status', 'approved')->sum('amount'))],
                ['label' => 'Expense approved', 'value' => $ctx->money($expenses->where('status', 'approved')->sum('amount'))],
            ],
            'columns' => ['Reference', 'Kind', 'Decision', 'When'],
            'rows' => $approvals->map(fn (FinanceApproval $approval) => [
                'Reference' => $approval->subject_type.' #'.$approval->subject_id,
                'Kind' => $approval->kind,
                'Decision' => $approval->status,
                'When' => $ctx->time($approval->decided_at),
            ])->values()->all(),
        ];
    }

    private function incomeExpenseLedgerSection(StaffEodContext $ctx): array
    {
        $incomes = $this->ownIncomes($ctx);
        $expenses = $this->ownExpenses($ctx);

        return [
            'title' => 'Income & Expense Ledger',
            'kpis' => [
                ['label' => 'Income entries', 'value' => $incomes->count()],
                ['label' => 'Income total', 'value' => $ctx->money($incomes->sum('amount'))],
                ['label' => 'Expense entries', 'value' => $expenses->count()],
                ['label' => 'Expense total', 'value' => $ctx->money($expenses->sum('amount'))],
                ['label' => 'Net movement', 'value' => $ctx->money($incomes->sum('amount') - $expenses->sum('amount'))],
            ],
            'columns' => ['Reference', 'Type', 'Description', 'Amount', 'Status'],
            'rows' => $incomes->map(fn (Income $i) => [
                'Reference' => $i->reference, 'Type' => 'Income',
                'Description' => $i->description ?? $i->source,
                'Amount' => $ctx->money($i->amount), 'Status' => $i->status,
            ])->concat($expenses->map(fn (Expense $e) => [
                'Reference' => $e->reference, 'Type' => 'Expense',
                'Description' => $e->description,
                'Amount' => $ctx->money($e->amount), 'Status' => $e->status,
            ]))->values()->all(),
        ];
    }

    private function payrollSection(StaffEodContext $ctx, bool $team): array
    {
        $id = $ctx->staff->id;
        $runs = $ctx->day('payroll_runs'.($team ? '_team' : ''), HrPayrollRun::class, fn ($q) => $team
            ? $q
            : $q->where('generated_by', $id)->orWhere('verified_by', $id)->orWhere('approved_by', $id));

        return [
            'title' => 'Payroll & Salary',
            'kpis' => [
                ['label' => 'Payroll runs', 'value' => $runs->count()],
                ['label' => 'Gross payroll', 'value' => $ctx->money($runs->sum('total_gross'))],
                ['label' => 'Deductions', 'value' => $ctx->money($runs->sum('total_deductions'))],
                ['label' => 'Net payroll', 'value' => $ctx->money($runs->sum('total_net'))],
            ],
            'columns' => ['Reference', 'Month', 'Status', 'Gross', 'Net'],
            'rows' => $runs->map(fn (HrPayrollRun $r) => [
                'Reference' => $r->reference, 'Month' => $r->month, 'Status' => $r->status,
                'Gross' => $ctx->money($r->total_gross), 'Net' => $ctx->money($r->total_net),
            ])->values()->all(),
        ];
    }

    private function accountingReconciliationSection(StaffEodContext $ctx): array
    {
        $id = $ctx->staff->id;
        $journals = $ctx->day('own_journals', JournalEntry::class, fn ($q) => $q->where('created_by', $id));
        $bank = $ctx->day('own_bank_reconciliations', BankReconciliation::class, fn ($q) => $q->where('reconciled_by', $id));
        $petty = $ctx->day('own_petty_cash', PettyCashTransaction::class, fn ($q) => $q->where('created_by', $id));
        $assets = $ctx->day('own_assets', FixedAsset::class, fn ($q) => $q);

        return [
            'title' => 'Accounting & Reconciliation',
            'kpis' => [
                ['label' => 'Journals posted', 'value' => $journals->count()],
                ['label' => 'Bank reconciliations', 'value' => $bank->count()],
                ['label' => 'Petty cash entries', 'value' => $petty->count()],
                ['label' => 'Petty cash amount', 'value' => $ctx->money($petty->sum('amount'))],
                ['label' => 'Fixed assets touched', 'value' => $assets->count()],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $journals->map(fn (JournalEntry $j) => [
                'Reference' => $j->reference, 'Activity' => 'Journal ('.$j->status.')',
                'Detail' => $j->description ?? $j->source_type, 'Time' => $ctx->time($j->created_at),
            ])->concat($bank->map(fn (BankReconciliation $b) => [
                'Reference' => 'BKR-'.$b->id, 'Activity' => 'Bank reconciliation',
                'Detail' => 'Variance '.$ctx->money($b->variance), 'Time' => $ctx->time($b->created_at),
            ]))->concat($petty->map(fn (PettyCashTransaction $p) => [
                'Reference' => $p->reference, 'Activity' => 'Petty cash ('.$p->type.')',
                'Detail' => $ctx->money($p->amount), 'Time' => $ctx->time($p->created_at),
            ]))->values()->all(),
        ];
    }

    /* ------------------------------------------------------------------ *
     * HR Officer
     * ------------------------------------------------------------------ */

    private function staffRosterSection(StaffEodContext $ctx): array
    {
        $changes = $ctx->day('roster_audit', AuditLog::class, fn ($q) => $q->whereIn('entity_type', ['User', 'Staff', 'Department', 'HrProfile', 'HrDocument'])->with('user'));
        $documents = $ctx->day('hr_documents', HrDocument::class, fn ($q) => $q);

        return [
            'title' => 'Staff Roster Changes',
            'kpis' => [
                ['label' => 'Roster actions', 'value' => $changes->count()],
                ['label' => 'Staff created', 'value' => $changes->filter(fn (AuditLog $a) => str_contains(strtolower((string) $a->action), 'create'))->count()],
                ['label' => 'HR documents', 'value' => $documents->count()],
            ],
            'columns' => ['Time', 'Action', 'Entity', 'Reference', 'By'],
            'rows' => $changes->map(fn (AuditLog $a) => [
                'Time' => $ctx->time($a->created_at), 'Action' => $a->action,
                'Entity' => $a->entity_type, 'Reference' => (string) $a->entity_id,
                'By' => $a->user?->name ?? 'Staff',
            ])->values()->all(),
        ];
    }

    private function timePlansSection(StaffEodContext $ctx): array
    {
        $plans = $ctx->day('time_plans', AttendanceTimePlan::class, fn ($q) => $q);
        $assignments = $ctx->day('time_plan_assignments', AttendanceTimePlanAssignment::class, fn ($q) => $q->with(['user', 'plan']));

        return [
            'title' => 'Attendance & Time Plans',
            'kpis' => [
                ['label' => 'Plans changed', 'value' => $plans->count()],
                ['label' => 'Assignments', 'value' => $assignments->count()],
                ['label' => 'Defaults set', 'value' => $plans->filter(fn (AttendanceTimePlan $p) => (bool) $p->is_default)->count()],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $plans->map(fn (AttendanceTimePlan $p) => [
                'Reference' => 'PLAN-'.$p->id, 'Activity' => 'Time plan ('.$p->name.')',
                'Detail' => $p->duty_hours.'h · '.($p->is_active ? 'Active' : 'Disabled'),
                'Time' => $ctx->time($p->created_at),
            ])->concat($assignments->map(fn (AttendanceTimePlanAssignment $a) => [
                'Reference' => 'ASN-'.$a->id, 'Activity' => 'Plan assignment',
                'Detail' => ($a->user?->name ?? 'Staff').' → '.($a->plan?->name ?? 'Default'),
                'Time' => $ctx->time($a->created_at),
            ]))->values()->all(),
        ];
    }

    private function leaveSection(StaffEodContext $ctx, bool $team): array
    {
        $leave = $team
            ? $ctx->day('team_leave', HrLeaveRequest::class, fn ($q) => $q->whereIn('user_id', $ctx->teamUserIds())->with('user'))
            : $ctx->day('own_leave', HrLeaveRequest::class, fn ($q) => $q->where('user_id', $ctx->staff->id)->orWhere('approved_by', $ctx->staff->id));

        return [
            'title' => 'Leave',
            'kpis' => [
                ['label' => 'Requests', 'value' => $leave->count()],
                ['label' => 'Approved', 'value' => $leave->where('status', 'approved')->count()],
                ['label' => 'Rejected', 'value' => $leave->where('status', 'rejected')->count()],
                ['label' => 'Days requested', 'value' => $ctx->money($leave->sum('days'))],
            ],
            'columns' => ['Staff', 'From', 'To', 'Days', 'Status'],
            'rows' => $leave->map(fn (HrLeaveRequest $l) => [
                'Staff' => $l->user?->name ?? 'Staff',
                'From' => $l->from_date?->format('Y-m-d') ?? '—',
                'To' => $l->to_date?->format('Y-m-d') ?? '—',
                'Days' => $ctx->money($l->days),
                'Status' => $l->status,
            ])->values()->all(),
        ];
    }

    private function staffDocumentsEngagementSection(StaffEodContext $ctx): array
    {
        $documents = $ctx->day('all_staff_documents', StaffDocument::class, fn ($q) => $q);
        $announcements = $ctx->day('all_announcements', StaffAnnouncement::class, fn ($q) => $q);
        $queries = $ctx->day('all_queries', StaffQuery::class, fn ($q) => $q->with('staff'));
        $comments = $ctx->day('all_comments', StaffComment::class, fn ($q) => $q->with('staff'));

        return [
            'title' => 'Staff Documents & Engagement',
            'kpis' => [
                ['label' => 'Documents uploaded', 'value' => $documents->count()],
                ['label' => 'Announcements', 'value' => $announcements->count()],
                ['label' => 'Queries', 'value' => $queries->count()],
                ['label' => 'Comments', 'value' => $comments->count()],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $documents->map(fn (StaffDocument $d) => [
                'Reference' => 'DOC-'.$d->id, 'Activity' => 'Document',
                'Detail' => $d->title, 'Time' => $ctx->time($d->created_at),
            ])->concat($announcements->map(fn (StaffAnnouncement $a) => [
                'Reference' => 'ANN-'.$a->id, 'Activity' => 'Announcement',
                'Detail' => $a->title, 'Time' => $ctx->time($a->created_at),
            ]))->concat($queries->map(fn (StaffQuery $q) => [
                'Reference' => 'QRY-'.$q->id, 'Activity' => 'Query ('.$q->status.')',
                'Detail' => $q->title, 'Time' => $ctx->time($q->created_at),
            ]))->concat($comments->map(fn (StaffComment $c) => [
                'Reference' => 'CMT-'.$c->id, 'Activity' => 'Comment ('.$c->type.')',
                'Detail' => $c->title ?? $c->body, 'Time' => $ctx->time($c->created_at),
            ]))->values()->all(),
        ];
    }

    /* ------------------------------------------------------------------ *
     * Auditor / Financial Auditor
     * ------------------------------------------------------------------ */

    private function auditFindingsSection(StaffEodContext $ctx): array
    {
        $id = $ctx->staff->id;
        $audits = $ctx->day('finance_audits', FinancialAudit::class, fn ($q) => $q->where('auditor_id', $id)->orWhere('finalized_by', $id));
        $lines = $ctx->day('financial_audit_lines', FinancialAuditLine::class, fn ($q) => $q->where('reviewed_by', $id));
        $stockAudits = $ctx->day('stock_audits', \App\Models\Audit::class, fn ($q) => $q->where('auditor_id', $id)->orWhere('executed_by', $id));

        return [
            'title' => 'Audit Findings Recorded',
            'kpis' => [
                ['label' => 'Finance audits', 'value' => $audits->count()],
                ['label' => 'Reviewed lines', 'value' => $lines->count()],
                ['label' => 'Exceptions flagged', 'value' => $lines->where('review_status', '!=', 'matched')->count()],
                ['label' => 'Stock audits', 'value' => $stockAudits->count()],
            ],
            'columns' => ['Reference', 'Activity', 'Detail', 'Time'],
            'rows' => $audits->map(fn (FinancialAudit $a) => [
                'Reference' => $a->reference, 'Activity' => 'Finance audit ('.$a->status.')',
                'Detail' => $a->title, 'Time' => $ctx->time($a->created_at),
            ])->concat($lines->map(fn (FinancialAuditLine $l) => [
                'Reference' => $l->sale_reference ?? ('LINE-'.$l->id), 'Activity' => 'Review ('.$l->review_status.')',
                'Detail' => $ctx->money($l->amount).' · '.$l->comment, 'Time' => $ctx->time($l->reviewed_at),
            ]))->concat($stockAudits->map(fn (\App\Models\Audit $a) => [
                'Reference' => $a->reference, 'Activity' => 'Stock audit ('.$a->status.')',
                'Detail' => $a->summary ?? $a->vault, 'Time' => $ctx->time($a->created_at),
            ]))->values()->all(),
        ];
    }

    private function reviewCoverageSection(StaffEodContext $ctx): array
    {
        $audit = $ctx->day('own_audit', AuditLog::class, fn ($q) => $q->where('user_id', $ctx->staff->id));
        $byAction = $audit->countBy('action')->sortDesc();

        return [
            'title' => 'Review Coverage',
            'kpis' => [
                ['label' => 'Review actions', 'value' => $audit->count()],
                ['label' => 'Entities inspected', 'value' => $audit->pluck('entity_type')->unique()->count()],
                ['label' => 'Exports run', 'value' => $byAction->filter(fn ($count, $action) => str_contains(strtolower((string) $action), 'export'))->sum()],
            ],
            'columns' => ['Action', 'Count'],
            'rows' => $byAction->map(fn ($count, $action) => ['Action' => (string) $action, 'Count' => (int) $count])->values()->all(),
        ];
    }

    private function complianceExceptionsSection(StaffEodContext $ctx): array
    {
        $flags = $ctx->day('risk_flags', RiskFlag::class, fn ($q) => $q);
        $rejected = $this->ownApprovals($ctx)->where('status', 'rejected');
        $variances = $ctx->day('team_sessions', SaleSession::class, fn ($q) => $ctx->branchScope($q))
            ->filter(fn (SaleSession $s) => (float) $s->variance !== 0.0 || (float) $s->stock_variance !== 0.0);

        return [
            'title' => 'Compliance Exceptions',
            'kpis' => [
                ['label' => 'Risk flags', 'value' => $flags->count()],
                ['label' => 'Rejected approvals', 'value' => $rejected->count()],
                ['label' => 'Session variances', 'value' => $variances->count()],
            ],
            'columns' => ['Reference', 'Exception', 'Detail', 'Time'],
            'rows' => $flags->map(fn (RiskFlag $f) => [
                'Reference' => 'RISK-'.$f->id, 'Exception' => $f->type.' ('.$f->level.')',
                'Detail' => $f->description, 'Time' => $ctx->time($f->created_at),
            ])->concat($rejected->map(fn (FinanceApproval $a) => [
                'Reference' => $a->subject_type.' #'.$a->subject_id, 'Exception' => 'Rejected '.$a->kind,
                'Detail' => $a->reason ?? '—', 'Time' => $ctx->time($a->decided_at),
            ]))->concat($variances->map(fn (SaleSession $s) => [
                'Reference' => $s->reference, 'Exception' => 'Session variance',
                'Detail' => 'Cash '.$ctx->money($s->variance).' · Stock '.$ctx->money($s->stock_variance),
                'Time' => $ctx->time($s->created_at),
            ]))->values()->all(),
        ];
    }

    /* ------------------------------------------------------------------ *
     * Business Admin / Super Admin
     * ------------------------------------------------------------------ */

    private function executiveOverviewSection(StaffEodContext $ctx): array
    {
        $sales = $ctx->day('team_sales', Sale::class, fn ($q) => $ctx->branchScope($q));
        $shifts = $ctx->day('team_shifts', Shift::class, fn ($q) => $ctx->branchScope($q));
        $sessions = $ctx->day('team_sessions', SaleSession::class, fn ($q) => $ctx->branchScope($q));
        $expenses = $ctx->day('all_expenses', Expense::class, fn ($q) => $q);
        $incomes = $ctx->day('all_incomes', Income::class, fn ($q) => $q);
        $attendance = $ctx->day('team_attendance', HrAttendance::class, fn ($q) => $q->whereIn('user_id', $ctx->teamUserIds()))
            ->filter(fn (HrAttendance $a) => $a->date?->toDateString() === $ctx->from->toDateString());

        return [
            'title' => 'Executive Overview',
            'kpis' => [
                ['label' => 'Sales total', 'value' => $ctx->money($sales->sum('total'))],
                ['label' => 'Sales count', 'value' => $sales->count()],
                ['label' => 'Shifts', 'value' => $shifts->count()],
                ['label' => 'Sale sessions', 'value' => $sessions->count()],
                ['label' => 'Income / Expense', 'value' => $ctx->money($incomes->sum('amount')).' / '.$ctx->money($expenses->sum('amount'))],
                ['label' => 'Hours worked', 'value' => $ctx->money($attendance->sum('hours'))],
            ],
            'columns' => ['Metric', 'Value'],
            'rows' => [
                ['Metric' => 'Approved sales', 'Value' => $ctx->money($sales->whereIn('status', ['completed', 'verified', 'partially_refunded'])->sum('total'))],
                ['Metric' => 'Cash sales', 'Value' => $ctx->money($sales->where('payment_status', 'paid')->sum('total'))],
                ['Metric' => 'Credit sales', 'Value' => $ctx->money($sales->where('payment_status', 'credit')->sum('total'))],
                ['Metric' => 'Refunds', 'Value' => $ctx->money($ctx->day('team_refunds', Refund::class, fn ($q) => $ctx->branchScope($q))->sum('total'))],
                ['Metric' => 'Expenses', 'Value' => $ctx->money($expenses->sum('amount'))],
                ['Metric' => 'Income', 'Value' => $ctx->money($incomes->sum('amount'))],
                ['Metric' => 'Late punches', 'Value' => $attendance->filter(fn (HrAttendance $a) => (bool) $a->is_late)->count()],
            ],
        ];
    }

    private function branchRepPerformanceSection(StaffEodContext $ctx): array
    {
        $sales = $ctx->day('team_sales', Sale::class, fn ($q) => $ctx->branchScope($q)->with(['user', 'branch']));
        $grouped = $sales->groupBy(fn (Sale $s) => ($s->branch?->name ?? 'Branch').' · '.($s->user?->name ?? 'Staff'))
            ->map(fn (Collection $group, string $key) => [
                'Group' => $key,
                'Transactions' => $group->count(),
                'Gross sales' => $ctx->money($group->sum('total')),
                'Discounts' => $ctx->money($group->sum('discount_total')),
            ])->sortByDesc('Gross sales')->values();

        return [
            'title' => 'Branch & Rep Performance',
            'kpis' => [
                ['label' => 'Groups active', 'value' => $grouped->count()],
                ['label' => 'Top performer', 'value' => $grouped->first()['Group'] ?? '—'],
                ['label' => 'Top gross', 'value' => $grouped->first()['Gross sales'] ?? 0],
            ],
            'columns' => ['Group', 'Transactions', 'Gross sales', 'Discounts'],
            'rows' => $grouped->all(),
        ];
    }

    private function approvalsDecisionsSection(StaffEodContext $ctx): array
    {
        $finance = $ctx->day('all_finance_approvals', FinanceApproval::class, fn ($q) => $q);
        $stock = $ctx->day('all_stock_adjustments', StockAdjustment::class, fn ($q) => $q->whereNotNull('decided_by'));
        $leave = $ctx->day('all_leave_requests', HrLeaveRequest::class, fn ($q) => $q->whereNotNull('decided_at'));
        $payroll = $ctx->day('all_payroll_runs', HrPayrollRun::class, fn ($q) => $q->whereNotNull('approved_by'));

        return [
            'title' => 'Approvals & Decisions',
            'kpis' => [
                ['label' => 'Finance decisions', 'value' => $finance->count()],
                ['label' => 'Stock decisions', 'value' => $stock->count()],
                ['label' => 'Leave decisions', 'value' => $leave->count()],
                ['label' => 'Payroll approvals', 'value' => $payroll->count()],
                ['label' => 'Rejected', 'value' => $finance->where('status', 'rejected')->count() + $stock->where('status', 'rejected')->count() + $leave->where('status', 'rejected')->count()],
            ],
            'columns' => ['Reference', 'Kind', 'Decision', 'Time'],
            'rows' => $finance->map(fn (FinanceApproval $a) => [
                'Reference' => $a->subject_type.' #'.$a->subject_id, 'Kind' => $a->kind,
                'Decision' => $a->status, 'Time' => $ctx->time($a->decided_at),
            ])->concat($stock->map(fn (StockAdjustment $a) => [
                'Reference' => 'ADJ-'.$a->id, 'Kind' => 'Stock adjustment',
                'Decision' => $a->status, 'Time' => $ctx->time($a->decided_at),
            ]))->concat($leave->map(fn (HrLeaveRequest $l) => [
                'Reference' => 'LEAVE-'.$l->id, 'Kind' => 'Leave request',
                'Decision' => $l->status, 'Time' => $ctx->time($l->decided_at),
            ]))->concat($payroll->map(fn (HrPayrollRun $r) => [
                'Reference' => $r->reference, 'Kind' => 'Payroll',
                'Decision' => $r->status, 'Time' => $ctx->time($r->updated_at),
            ]))->values()->all(),
        ];
    }

    private function exceptionsVariancesSection(StaffEodContext $ctx): array
    {
        $variances = $ctx->day('team_shifts', Shift::class, fn ($q) => $ctx->branchScope($q))
            ->filter(fn (Shift $s) => (float) $s->variance !== 0.0 || (float) $s->stock_variance !== 0.0)
            ->map(fn (Shift $s) => ['Reference' => $s->reference, 'Exception' => 'Shift variance', 'Detail' => 'Cash '.$ctx->money($s->variance).' · Stock '.$ctx->money($s->stock_variance), 'Time' => $ctx->time($s->created_at)]);
        $sessions = $ctx->day('team_sessions', SaleSession::class, fn ($q) => $ctx->branchScope($q))
            ->filter(fn (SaleSession $s) => (float) $s->variance !== 0.0 || (float) $s->stock_variance !== 0.0)
            ->map(fn (SaleSession $s) => ['Reference' => $s->reference, 'Exception' => 'Session variance', 'Detail' => 'Cash '.$ctx->money($s->variance).' · Stock '.$ctx->money($s->stock_variance), 'Time' => $ctx->time($s->created_at)]);
        $flags = $ctx->day('risk_flags', RiskFlag::class, fn ($q) => $q)
            ->map(fn (RiskFlag $f) => ['Reference' => 'RISK-'.$f->id, 'Exception' => $f->type.' ('.$f->level.')', 'Detail' => $f->description, 'Time' => $ctx->time($f->created_at)]);
        $late = $ctx->day('team_attendance', HrAttendance::class, fn ($q) => $q->whereIn('user_id', $ctx->teamUserIds()))
            ->filter(fn (HrAttendance $a) => (bool) $a->is_late)
            ->map(fn (HrAttendance $a) => ['Reference' => 'ATT-'.$a->id, 'Exception' => 'Late punch', 'Detail' => $a->late_minutes.' mins late', 'Time' => $ctx->time($a->check_in)]);
        $rows = $variances->concat($sessions)->concat($flags)->concat($late)->values()->all();

        return [
            'title' => 'Exceptions & Variances',
            'kpis' => [
                ['label' => 'Exceptions', 'value' => count($rows)],
                ['label' => 'Cash / stock variances', 'value' => $variances->count() + $sessions->count()],
                ['label' => 'Risk flags', 'value' => $flags->count()],
                ['label' => 'Late punches', 'value' => $late->count()],
            ],
            'columns' => ['Reference', 'Exception', 'Detail', 'Time'],
            'rows' => $rows,
        ];
    }

    private function systemSettingsSection(StaffEodContext $ctx): array
    {
        $settings = $ctx->day('settings_audit', AuditLog::class, fn ($q) => $q->whereIn('entity_type', ['BusinessSetting', 'Business', 'Branch', 'Role', 'Permission', 'AttendanceTimePlan', 'Printer', 'ShiftConfig'])->with('user'));

        return [
            'title' => 'System & Settings Changes',
            'kpis' => [
                ['label' => 'Settings changes', 'value' => $settings->count()],
                ['label' => 'By', 'value' => $settings->pluck('user_id')->unique()->count()],
            ],
            'columns' => ['Time', 'Action', 'Entity', 'Reference', 'By'],
            'rows' => $settings->map(fn (AuditLog $a) => [
                'Time' => $ctx->time($a->created_at), 'Action' => $a->action,
                'Entity' => $a->entity_type, 'Reference' => (string) $a->entity_id,
                'By' => $a->user?->name ?? 'Staff',
            ])->values()->all(),
        ];
    }
}
