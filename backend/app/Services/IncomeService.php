<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Income;
use App\Models\IncomeApproval;
use App\Models\IncomeCategory;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;

class IncomeService
{
    public function __construct(
        private readonly FinanceApprovalService $finance,
        private readonly AccountingService $accounting,
        private readonly JournalService $journal,
    ) {
    }

    public function request(User $user, array $data): Income
    {
        $category = IncomeCategory::query()->findOrFail((int) $data['income_category_id']);

        $income = Income::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => $data['branch_id'] ?? TenantContext::branchId(),
            'reference' => ReferenceGenerator::make('INC'),
            'income_category_id' => (int) $category->id,
            'source' => 'manual',
            'description' => trim((string) $data['description']),
            'receipt_path' => $data['receipt_path'] ?? null,
            'amount' => round((float) $data['amount'], 2),
            'income_date' => $data['income_date'] ?? now()->toDateString(),
            'status' => 'pending',
            'recorded_by' => $user->id,
        ]);

        $this->finance->request(
            $user,
            'income',
            (int) $income->id,
            FinanceApprovalService::INCOME,
            [],
            [],
            'Income requires finance approval.',
        );

        AuditLog::record('income.created', 'income', $income->id, [
            'reference' => $income->reference,
            'amount' => (float) $income->amount,
        ]);

        return $income->load(['category', 'branch', 'recorder']);
    }

    public function decide(Income $income, string $decision, User $approver, ?string $notes): Income
    {
        if ($income->status !== 'pending') {
            throw new ApiException('invalid_state', 'This income has already been decided.', 422);
        }

        if (! in_array($decision, ['approved', 'rejected'], true)) {
            throw new ApiException('validation_error', 'Invalid decision.', 422);
        }

        $income->forceFill([
            'status' => $decision,
            'approved_by' => $decision === 'approved' ? $approver->id : null,
            'approved_at' => $decision === 'approved' ? now() : null,
        ])->save();

        IncomeApproval::create([
            'income_id' => $income->id,
            'approver_id' => $approver->id,
            'decision' => $decision,
            'notes' => $notes,
        ]);

        if ($decision === 'approved') {
            $this->post($income, $approver->id);
        }

        AuditLog::record('income.'.$decision, 'income', $income->id, ['amount' => (float) $income->amount]);

        return $income->fresh(['category', 'branch', 'recorder', 'approver']);
    }

    public function post(Income $income, ?int $userId): void
    {
        $this->accounting->postOnce(
            'credit',
            'income',
            $income->category?->name ?? 'Sales',
            $income->reference,
            (float) $income->amount,
            'income',
            (int) $income->id,
            $income->branch_id === null ? null : (int) $income->branch_id,
            $userId,
            $income->income_date instanceof Carbon ? $income->income_date : Carbon::parse((string) $income->income_date),
        );

        if ($income->status !== 'posted') {
            $income->forceFill(['status' => 'posted'])->save();
        }

        $cash = $this->journal->accountByCode('1100');
        $incomeAccount = $this->journal->incomeAccount($income->category?->name);
        if ($cash !== null && $incomeAccount !== null) {
            $date = $income->income_date instanceof Carbon
                ? $income->income_date
                : Carbon::parse((string) $income->income_date);
            $this->journal->postForSource(
                $this->journal->actor($userId),
                'income',
                (int) $income->id,
                'Income: '.($income->description ?? $income->reference),
                $date->toDateString(),
                $this->journal->accountLines($cash, $incomeAccount, (float) $income->amount, $income->description),
                $income->branch_id === null ? null : (int) $income->branch_id,
            );
        }
    }

    /**
     * Sales income is created only after finance verification, so it is posted
     * immediately and never enters the approval queue.
     */
    public function postSaleIncome(\App\Models\Sale $sale, ?int $userId): ?Income
    {
        $category = IncomeCategory::query()
            ->where('business_id', $sale->business_id)
            ->where('name', 'Sales')
            ->first();

        if ($category === null) {
            return null;
        }

        $existing = Income::query()
            ->where('business_id', $sale->business_id)
            ->where('source', 'sale')
            ->where('source_reference', $sale->reference)
            ->first();

        if ($existing !== null) {
            return $existing;
        }

        $income = Income::create([
            'business_id' => $sale->business_id,
            'branch_id' => $sale->branch_id,
            'reference' => ReferenceGenerator::make('INC'),
            'income_category_id' => $category->id,
            'source' => 'sale',
            'source_reference' => $sale->reference,
            'description' => 'Sale '.$sale->reference,
            'amount' => (float) $sale->total,
            'income_date' => $sale->created_at?->toDateString() ?? now()->toDateString(),
            'status' => 'posted',
            'recorded_by' => $userId ?? (int) $sale->user_id,
            'approved_by' => $userId,
            'approved_at' => now(),
        ]);

        $this->post($income, $userId ?? (int) $sale->user_id);

        return $income;
    }
}
