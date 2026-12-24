<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\BusinessSetting;
use App\Models\Customer;
use App\Models\ExpenseApproval;
use App\Models\FinanceApproval;
use App\Models\Income;
use App\Models\Notification;
use App\Models\Payment;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * Single entry point for every financial decision that requires finance sign-off.
 */
class FinanceApprovalService
{
    public const SETTING_MODE = 'finance_approval_mode';

    public const MODE_FULL_GATE = 'full_gate';

    public const MODE_VERIFICATION_ONLY = 'verification_only';

    public const SALE_VERIFICATION = 'sale_verification';

    public const CREDIT_SALE = 'credit_sale';

    public const DISCOUNT_SALE = 'discount_sale';

    public const PRICE_CHANGE = 'price_change';

    public const EXPENSE = 'expense';

    public const SESSION_CLOSE = 'sale_session_close';

    public const SHIFT_CLOSE = 'shift_close';

    public const INCOME = 'income';

    public const SALARY_EXPENSE = 'salary_expense';

    public function __construct(
        private readonly InventoryService $inventory,
        private readonly CustomerLedgerService $ledger,
        private readonly JournalService $journal,
    ) {
    }

    public static function mode(): string
    {
        $value = BusinessSetting::value(self::SETTING_MODE);

        return $value === self::MODE_VERIFICATION_ONLY ? self::MODE_VERIFICATION_ONLY : self::MODE_FULL_GATE;
    }

    public static function isFullGate(): bool
    {
        return self::mode() === self::MODE_FULL_GATE;
    }

    public function setMode(string $mode): string
    {
        if (! in_array($mode, [self::MODE_FULL_GATE, self::MODE_VERIFICATION_ONLY], true)) {
            throw new ApiException('validation_error', 'Invalid finance approval mode.', 422);
        }

        BusinessSetting::query()->updateOrCreate(
            ['business_id' => TenantContext::businessId(), 'branch_id' => null, 'setting_key' => self::SETTING_MODE],
            ['value' => $mode],
        );

        return $mode;
    }

    public function request(
        User $requester,
        string $subjectType,
        int $subjectId,
        string $kind,
        array $newValues = [],
        array $oldValues = [],
        ?string $reason = null,
    ): FinanceApproval {
        $approval = FinanceApproval::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => TenantContext::branchId(),
            'subject_type' => $subjectType,
            'subject_id' => $subjectId,
            'kind' => $kind,
            'status' => 'pending',
            'requested_by' => $requester->id,
            'reason' => $reason,
            'old_values' => $oldValues === [] ? null : $oldValues,
            'new_values' => $newValues === [] ? null : $newValues,
        ]);

        $this->notifyFinance($approval, $requester);

        return $approval;
    }

    public function decide(FinanceApproval $approval, string $decision, User $approver, ?string $notes): FinanceApproval
    {
        if ($approval->status !== 'pending') {
            throw new ApiException('invalid_state', 'This request has already been decided.', 422);
        }

        if (! in_array($decision, ['approved', 'rejected'], true)) {
            throw new ApiException('validation_error', 'Invalid decision.', 422);
        }

        return DB::transaction(function () use ($approval, $decision, $approver, $notes) {
            $approval->forceFill([
                'status' => $decision,
                'approver_id' => $approver->id,
                'notes' => $notes,
                'decided_at' => now(),
            ])->save();

            if ($decision === 'approved') {
                $this->applyApproval($approval, $approver);
            } else {
                $this->rejectSubject($approval);
            }

            AuditLog::record('finance.approval_decided', 'finance_approval', $approval->id, [
                'kind' => $approval->kind,
                'subject_type' => $approval->subject_type,
                'subject_id' => $approval->subject_id,
                'decision' => $decision,
            ]);

            if ($approval->requested_by !== null && (int) $approval->requested_by !== (int) $approver->id) {
                Notification::notify(
                    (int) $approval->requested_by,
                    'finance.approval_decided',
                    $decision === 'approved' ? 'Finance request approved' : 'Finance request rejected',
                    sprintf('Your %s request was %s.', str_replace('_', ' ', $approval->kind), $decision),
                    ['approval_id' => (int) $approval->id, 'status' => $decision],
                    $approval->branch_id === null ? null : (int) $approval->branch_id,
                );
            }

            return $approval->fresh(['requester', 'approver']);
        });
    }

    private function applyApproval(FinanceApproval $approval, User $approver): void
    {
        switch ($approval->subject_type) {
            case 'sale':
                $this->finalizeSale($approval, $approver);
                break;
            case 'expense':
                $this->finalizeExpense($approval, $approver);
                break;
            case 'income':
                app(IncomeService::class)->decide(
                    Income::query()->findOrFail($approval->subject_id),
                    'approved',
                    $approver,
                    $approval->notes,
                );
                break;
            case 'product':
                $this->applyPriceChange($approval);
                break;
            case 'sale_session':
                app(SaleSessionService::class)->close(
                    SaleSession::query()->findOrFail($approval->subject_id),
                    (float) ($approval->new_values['closing_amount'] ?? 0),
                    $approval->new_values['notes'] ?? null,
                    $approver,
                    $approval->new_values['stock_confirmation'] ?? [],
                );
                break;
            case 'shift':
                app(ShiftService::class)->close(
                    Shift::query()->findOrFail($approval->subject_id),
                    isset($approval->new_values['actual_cash']) ? (float) $approval->new_values['actual_cash'] : null,
                    $approval->new_values['notes'] ?? null,
                    $approver->id,
                );
                break;
        }
    }

    private function finalizeSale(FinanceApproval $approval, User $approver): void
    {
        $sale = Sale::query()->with(['items', 'branch.business', 'customer'])->findOrFail($approval->subject_id);
        $method = $approval->new_values['method'] ?? $sale->approval_state['method'] ?? 'cash';

        if (! ($approval->new_values['finalized_at_request'] ?? false)) {
            foreach ($sale->items as $item) {
                $cost = $this->inventory->consumeFefo(
                    (int) $sale->branch_id,
                    (int) $item->product_id,
                    $item->variant_id === null ? null : (int) $item->variant_id,
                    (float) $item->quantity,
                    'out',
                    $sale->reference,
                    (int) $sale->user_id,
                );
                $item->forceFill(['cost_price' => round($cost, 2)])->save();
            }

            if ($method === 'deposit') {
                $depositId = $approval->new_values['customer_deposit_id']
                    ?? ($sale->approval_state['customer_deposit_id'] ?? null);
                $deposit = $depositId === null
                    ? null
                    : \App\Models\CustomerDeposit::query()->find((int) $depositId);
                if ($deposit === null) {
                    throw new ApiException('INVALID_DEPOSIT', 'The selected customer deposit no longer exists.', 422);
                }
                app(CustomerDepositService::class)->applyToSale($approver, $deposit, $sale);
            } elseif ($method === 'credit' && $sale->customer !== null) {
                $this->ledger->charge($sale->customer, (float) $sale->total, 'Credit sale '.$sale->reference, $sale->reference);
            } else {
                Payment::create([
                    'business_id' => $sale->business_id,
                    'branch_id' => $sale->branch_id,
                    'sale_id' => $sale->id,
                    'customer_id' => $sale->customer_id,
                    'reference' => ReferenceGenerator::make('PAY'),
                    'method' => $method === 'split' ? 'cash' : $method,
                    'amount' => (float) $sale->total,
                    'status' => 'confirmed',
                    'created_by' => $approver->id,
                    'confirmed_by' => $approver->id,
                    'confirmed_at' => now(),
                ]);
            }
        }

        $state = $sale->approval_state ?? [];
        $state['status'] = 'approved';
        $state['approved_by'] = $approver->id;

        $sale->forceFill([
            'status' => self::isFullGate() ? 'verified' : 'completed',
            'verification_status' => 'verified',
            'payment_status' => $method === 'credit' ? 'credit' : 'paid',
            'paid_amount' => $method === 'credit' ? 0 : (float) $sale->total,
            'approval_state' => $state,
        ])->save();

        app(IncomeService::class)->postSaleIncome($sale, $approver->id);

        $debit = $this->journal->accountByCode($method === 'credit' ? '1300' : '1100');
        $sales = $this->journal->accountByCode('4100');
        if ($debit !== null && $sales !== null) {
            $this->journal->postForSource(
                $approver,
                'sale',
                (int) $sale->id,
                'Sale '.$sale->reference,
                $sale->created_at?->toDateString() ?? now()->toDateString(),
                $this->journal->accountLines($debit, $sales, (float) $sale->total, 'Sale '.$sale->reference),
                $sale->branch_id === null ? null : (int) $sale->branch_id,
            );
        }
    }

    private function finalizeExpense(FinanceApproval $approval, User $approver): void
    {
        $expense = \App\Models\Expense::query()->findOrFail($approval->subject_id);
        $expense->forceFill([
            'status' => 'approved',
            'approved_by' => $approver->id,
            'approved_at' => now(),
        ])->save();

        ExpenseApproval::create([
            'expense_id' => $expense->id,
            'approver_id' => $approver->id,
            'decision' => 'approved',
            'notes' => $approval->notes,
        ]);

        $date = $expense->expense_date instanceof \Illuminate\Support\Carbon
            ? $expense->expense_date
            : \Illuminate\Support\Carbon::parse((string) ($expense->expense_date ?? $expense->created_at));

        app(AccountingService::class)->postOnce(
            'debit',
            'expense',
            $expense->category?->name,
            $expense->reference,
            (float) $expense->amount,
            'expense',
            (int) $expense->id,
            (int) $expense->branch_id,
            $approver->id,
            $date,
        );

        $cash = $this->journal->accountByCode('1100');
        $expenseAccount = $this->journal->expenseAccount($expense->category?->name);
        if ($cash !== null && $expenseAccount !== null) {
            $this->journal->postForSource(
                $approver,
                'expense',
                (int) $expense->id,
                'Expense: '.($expense->description ?? $expense->reference),
                $date->toDateString(),
                $this->journal->accountLines($expenseAccount, $cash, (float) $expense->amount, $expense->description),
                (int) $expense->branch_id,
            );
        }
    }

    private function applyPriceChange(FinanceApproval $approval): void
    {
        $product = Product::query()->findOrFail($approval->subject_id);
        $new = $approval->new_values ?? [];

        $product->forceFill(array_filter([
            'selling_price' => $new['selling_price'] ?? null,
            'cost_price' => $new['cost_price'] ?? null,
            'tax_rate' => $new['tax_rate'] ?? null,
        ], fn ($value) => $value !== null))->save();
    }

    private function rejectSubject(FinanceApproval $approval): void
    {
        switch ($approval->subject_type) {
            case 'sale':
                $sale = Sale::query()->findOrFail($approval->subject_id);
                $state = $sale->approval_state ?? [];
                $state['status'] = 'rejected';
                $sale->forceFill([
                    'status' => 'cancelled',
                    'verification_status' => 'rejected',
                    'payment_status' => 'cancelled',
                    'approval_state' => $state,
                ])->save();
                break;
            case 'expense':
                \App\Models\Expense::query()->whereKey($approval->subject_id)->update(['status' => 'rejected']);
                break;
            case 'income':
                Income::query()->whereKey($approval->subject_id)->update(['status' => 'rejected']);
                break;
            case 'sale_session':
                SaleSession::query()->whereKey($approval->subject_id)->update(['approval_status' => 'rejected']);
                break;
            case 'shift':
                Shift::query()->whereKey($approval->subject_id)->update(['approval_status' => 'rejected']);
                break;
        }
    }

    private function notifyFinance(FinanceApproval $approval, User $requester): void
    {
        $recipients = User::withoutGlobalScope('tenant-business')
            ->where('business_id', $approval->business_id)
            ->where('is_active', true)
            ->get()
            ->filter(fn (User $user) => $user->can('finance.payment_approve') || $user->hasRole('Finance Officer'));

        foreach ($recipients as $user) {
            if ((int) $user->id === (int) $requester->id) {
                continue;
            }

            Notification::notify(
                (int) $user->id,
                'finance.approval_pending',
                'Finance approval requested',
                sprintf('%s requested approval for %s.', $requester->name, str_replace('_', ' ', $approval->kind)),
                [
                    'approval_id' => (int) $approval->id,
                    'kind' => $approval->kind,
                    'subject_type' => $approval->subject_type,
                    'subject_id' => (int) $approval->subject_id,
                ],
                $approval->branch_id === null ? null : (int) $approval->branch_id,
            );
        }
    }
}
