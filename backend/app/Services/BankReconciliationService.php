<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Account;
use App\Models\AuditLog;
use App\Models\BankAccount;
use App\Models\BankReconciliation;
use App\Models\BankStatementLine;
use App\Models\JournalLine;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class BankReconciliationService
{
    /** @return array<int, array<string, mixed>> */
    public function accounts(): array
    {
        $today = now()->toDateString();

        $query = BankAccount::query();
        TenantContext::scopeToBranchOrShared($query);

        return $query
            ->with('chartAccount')
            ->orderBy('code')
            ->get()
            ->map(function (BankAccount $account) use ($today) {
                $data = $account->present();
                $data['system_balance'] = $this->systemBalance($account, $today);
                $data['statement_balance'] = $this->statementBalance($account, $today);

                return $data;
            })
            ->all();
    }

    public function createAccount(User $user, array $data): BankAccount
    {
        $account = BankAccount::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => isset($data['branch_id']) ? (int) $data['branch_id'] : null,
            'code' => $data['code'],
            'name' => $data['name'],
            'account_number' => $data['account_number'] ?? null,
            'chart_account_id' => (int) ($data['chart_account_id'] ?? Account::query()->where('code', '1200')->firstOrFail()->id),
            'opening_balance' => round((float) ($data['opening_balance'] ?? 0), 2),
            'status' => 'active',
        ]);

        AuditLog::record('bank.account_created', 'bank_account', (int) $account->id, ['code' => $account->code]);

        return $account->load('chartAccount');
    }

    public function updateAccount(User $user, BankAccount $account, array $data): BankAccount
    {
        $account->fill(array_filter([
            'name' => $data['name'] ?? null,
            'account_number' => array_key_exists('account_number', $data) ? $data['account_number'] : null,
            'status' => $data['status'] ?? null,
        ], fn ($value) => $value !== null))->save();

        AuditLog::record('bank.account_updated', 'bank_account', (int) $account->id, $data);

        return $account->load('chartAccount');
    }

    public function statementLines(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        $query = BankStatementLine::query();
        TenantContext::scopeToBranch($query, 'bank_statement_lines.branch_id');

        return $query
            ->with(['bankAccount', 'journalLine.entry'])
            ->when(! empty($filters['account_id']), fn ($q) => $q->where('bank_account_id', (int) $filters['account_id']))
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('statement_date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('statement_date', '<=', $filters['to']))
            ->orderByDesc('statement_date')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function addLine(User $user, BankAccount $account, array $data): BankStatementLine
    {
        $line = BankStatementLine::create([
            'business_id' => TenantContext::businessId(),
            'bank_account_id' => $account->id,
            'statement_date' => $data['date'] ?? now()->toDateString(),
            'description' => $data['description'],
            'reference' => $data['reference'] ?? null,
            'amount' => round((float) $data['amount'], 2),
            'status' => 'unmatched',
            'created_by' => $user->id,
        ]);

        return $line->load(['bankAccount', 'journalLine.entry']);
    }

    /**
     * Import statement lines from CSV.
     * Expected columns: date, description, reference, amount.
     * Money in is positive; money out is negative.
     *
     * @return array{imported: int, skipped: int, errors: array<int, string>}
     */
    public function importLines(User $user, BankAccount $account, UploadedFile $file): array
    {
        $handle = fopen($file->getRealPath(), 'r');
        if ($handle === false) {
            throw new ApiException('CSV_READ_FAILED', 'Could not read the CSV file.', 422);
        }

        $imported = 0;
        $skipped = 0;
        $errors = [];

        DB::transaction(function () use ($handle, $account, $user, &$imported, &$skipped, &$errors) {
            $row = 0;
            while (($data = fgetcsv($handle, 2000, ',')) !== false) {
                $row += 1;
                $cells = array_map(fn ($cell) => is_string($cell) ? trim($cell) : '', $data);
                $dateText = $cells[0] ?? '';
                $description = $cells[1] ?? '';
                $reference = $cells[2] ?? '';
                $amountText = $cells[3] ?? '';

                // Skip a header row.
                if ($row === 1 && in_array(strtolower($dateText), ['date', 'transaction date', 'posted date'], true)) {
                    continue;
                }
                if ($description === '' || $amountText === '') {
                    $skipped += 1;
                    continue;
                }

                try {
                    $date = Carbon::parse($dateText)->toDateString();
                } catch (\Throwable) {
                    $skipped += 1;
                    $errors[] = sprintf('Row %d: invalid date "%s".', $row, $dateText);
                    continue;
                }

                $cleanAmount = str_replace([',', ' ', '₦', 'NGN'], '', $amountText);
                if (! is_numeric($cleanAmount)) {
                    $skipped += 1;
                    $errors[] = sprintf('Row %d: invalid amount "%s".', $row, $amountText);
                    continue;
                }
                $amount = round((float) $cleanAmount, 2);

                $duplicate = BankStatementLine::query()
                    ->where('bank_account_id', $account->id)
                    ->whereDate('statement_date', $date)
                    ->where('description', $description)
                    ->where('amount', $amount)
                    ->exists();
                if ($duplicate) {
                    $skipped += 1;
                    continue;
                }

                BankStatementLine::create([
                    'business_id' => TenantContext::businessId(),
                    'bank_account_id' => $account->id,
                    'statement_date' => $date,
                    'description' => $description,
                    'reference' => $reference === '' ? null : $reference,
                    'amount' => $amount,
                    'status' => 'unmatched',
                    'created_by' => $user->id,
                ]);
                $imported += 1;
            }
        });

        fclose($handle);

        AuditLog::record('bank.lines_imported', 'bank_account', (int) $account->id, [
            'imported' => $imported,
            'skipped' => $skipped,
        ]);

        return ['imported' => $imported, 'skipped' => $skipped, 'errors' => array_slice($errors, 0, 5)];
    }

    public function match(User $user, BankStatementLine $line): BankStatementLine
    {
        if ($line->status === 'matched') {
            throw new ApiException('LINE_ALREADY_MATCHED', 'This statement line is already matched.', 422);
        }

        $amount = round(abs((float) $line->amount), 2);
        $date = Carbon::parse($line->statement_date);
        $alreadyMatched = BankStatementLine::query()
            ->whereNotNull('journal_line_id')
            ->pluck('journal_line_id')
            ->all();

        $candidate = JournalLine::query()
            ->with('entry')
            ->where('account_id', $line->bankAccount->chart_account_id)
            ->whereNotIn('id', $alreadyMatched)
            // For an asset account, money in is a debit and money out is a credit.
            ->when($line->amount > 0, fn ($q) => $q->where('debit', $amount)->where('credit', 0))
            ->when($line->amount < 0, fn ($q) => $q->where('credit', $amount)->where('debit', 0))
            ->whereHas('entry', fn ($q) => $q->whereDate('entry_date', '>=', $date->copy()->subDays(7)->toDateString())
                ->whereDate('entry_date', '<=', $date->copy()->addDays(7)->toDateString()))
            ->orderBy('id')
            ->first();

        if ($candidate === null) {
            throw new ApiException(
                'NO_MATCHING_POSTING',
                'No unmatched bank posting within 7 days for this amount.',
                422,
            );
        }

        $line->forceFill([
            'journal_line_id' => (int) $candidate->id,
            'status' => 'matched',
        ])->save();

        AuditLog::record('bank.line_matched', 'bank_statement_line', (int) $line->id, [
            'journal_line_id' => (int) $candidate->id,
        ]);

        return $line->load(['bankAccount', 'journalLine.entry']);
    }

    public function unmatch(User $user, BankStatementLine $line): BankStatementLine
    {
        $line->forceFill(['journal_line_id' => null, 'status' => 'unmatched'])->save();
        AuditLog::record('bank.line_unmatched', 'bank_statement_line', (int) $line->id, []);

        return $line->load(['bankAccount', 'journalLine.entry']);
    }

    public function summary(BankAccount $account, ?string $asOf = null): array
    {
        $asOf ??= now()->toDateString();
        $system = $this->systemBalance($account, $asOf);
        $statement = $this->statementBalance($account, $asOf);
        $lines = BankStatementLine::query()
            ->with(['bankAccount', 'journalLine.entry'])
            ->where('bank_account_id', $account->id)
            ->whereDate('statement_date', '<=', $asOf)
            ->orderByDesc('statement_date')
            ->get();

        return [
            'account' => $account->present(),
            'as_of' => $asOf,
            'system_balance' => $system,
            'statement_balance' => $statement,
            'variance' => round($statement - $system, 2),
            'matched_count' => $lines->where('status', 'matched')->count(),
            'unmatched_count' => $lines->where('status', 'unmatched')->count(),
            'unmatched_lines' => $lines->where('status', 'unmatched')->map(fn (BankStatementLine $line) => $line->present())->values()->all(),
        ];
    }

    public function reconcile(User $user, BankAccount $account, array $data): BankReconciliation
    {
        return DB::transaction(function () use ($user, $account, $data) {
            $asOf = $data['date'] ?? now()->toDateString();
            $system = $this->systemBalance($account, $asOf);
            $statement = $this->statementBalance($account, $asOf);
            $lines = BankStatementLine::query()
                ->where('bank_account_id', $account->id)
                ->whereDate('statement_date', '<=', $asOf)
                ->get();

            $record = BankReconciliation::create([
                'business_id' => TenantContext::businessId(),
                'bank_account_id' => $account->id,
                'reconciliation_date' => $asOf,
                'statement_balance' => $statement,
                'system_balance' => $system,
                'variance' => round($statement - $system, 2),
                'matched_count' => $lines->where('status', 'matched')->count(),
                'unmatched_count' => $lines->where('status', 'unmatched')->count(),
                'notes' => $data['notes'] ?? null,
                'reconciled_by' => $user->id,
            ]);

            BankStatementLine::query()
                ->where('bank_account_id', $account->id)
                ->where('status', 'matched')
                ->whereDate('statement_date', '<=', $asOf)
                ->update(['reconciliation_id' => (int) $record->id]);

            AuditLog::record('bank.reconciled', 'bank_account', (int) $account->id, [
                'variance' => $record->variance,
            ]);

            return $record->load(['bankAccount', 'reconciler']);
        });
    }

    public function reconciliations(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        $query = BankReconciliation::query()->whereHas('bankAccount', fn ($q) => TenantContext::scopeToBranch($q));

        return $query
            ->with(['bankAccount', 'reconciler'])
            ->when(! empty($filters['account_id']), fn ($q) => $q->where('bank_account_id', (int) $filters['account_id']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('reconciliation_date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('reconciliation_date', '<=', $filters['to']))
            ->orderByDesc('reconciliation_date')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    private function systemBalance(BankAccount $account, string $asOf): float
    {
        $amount = (float) JournalLine::query()
            ->where('account_id', $account->chart_account_id)
            ->whereHas('entry', fn ($q) => $q->whereDate('entry_date', '<=', $asOf))
            ->sum(DB::raw('debit - credit'));

        return round((float) $account->opening_balance + $amount, 2);
    }

    private function statementBalance(BankAccount $account, string $asOf): float
    {
        $amount = (float) BankStatementLine::query()
            ->where('bank_account_id', $account->id)
            ->whereDate('statement_date', '<=', $asOf)
            ->sum('amount');

        return round((float) $account->opening_balance + $amount, 2);
    }
}
