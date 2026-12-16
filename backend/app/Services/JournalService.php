<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Account;
use App\Models\AuditLog;
use App\Models\JournalEntry;
use App\Models\JournalLine;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Carbon;

class JournalService
{
    /** Post a balanced double-entry journal. */
    public function post(User $user, array $data): JournalEntry
    {
        $lines = $data['lines'] ?? [];
        if (count($lines) < 2) {
            throw new ApiException('INSUFFICIENT_LINES', 'A journal needs at least two lines.', 422);
        }

        $debit = 0.0;
        $credit = 0.0;
        $prepared = [];

        foreach ($lines as $line) {
            $account = Account::query()->findOrFail((int) $line['account_id']);
            abort_unless((bool) $account->is_active, 422, 'Cannot post to an inactive account.');
            $d = round((float) ($line['debit'] ?? 0), 2);
            $c = round((float) ($line['credit'] ?? 0), 2);

            if ($d < 0 || $c < 0 || ($d > 0 && $c > 0) || ($d === 0.0 && $c === 0.0)) {
                throw new ApiException('INVALID_LINE', 'Each line needs either a debit or a credit, not both.', 422);
            }

            $debit += $d;
            $credit += $c;
            $prepared[] = [
                'account_id' => (int) $account->id,
                'debit' => $d,
                'credit' => $c,
                'description' => $line['description'] ?? null,
            ];
        }

        if (abs($debit - $credit) > 0.01) {
            throw new ApiException(
                'UNBALANCED_JOURNAL',
                sprintf('Debits (%s) must equal credits (%s).', number_format($debit, 2), number_format($credit, 2)),
                422,
            );
        }

        return \Illuminate\Support\Facades\DB::transaction(function () use ($user, $data, $prepared) {
            $entry = JournalEntry::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => isset($data['branch_id']) ? (int) $data['branch_id'] : TenantContext::branchId(),
                'reference' => ReferenceGenerator::make('JV'),
                'entry_date' => $data['entry_date'] ?? now()->toDateString(),
                'description' => $data['description'] ?? null,
                'source_type' => $data['source_type'] ?? null,
                'source_id' => isset($data['source_id']) ? (int) $data['source_id'] : null,
                'status' => 'posted',
                'created_by' => $user->id,
            ]);

            foreach ($prepared as $line) {
                JournalLine::create(array_merge($line, [
                    'business_id' => TenantContext::businessId(),
                    'journal_entry_id' => $entry->id,
                ]));
            }

            AuditLog::record('journal.posted', 'journal_entry', $entry->id, [
                'reference' => $entry->reference,
            ]);

            return $entry->load('lines');
        });
    }

    /** Post once per source event (idempotent). */
    public function postForSource(
        User $user,
        string $sourceType,
        int $sourceId,
        string $description,
        string $date,
        array $lines,
        ?int $branchId = null,
    ): ?JournalEntry {
        $existing = JournalEntry::query()
            ->where('source_type', $sourceType)
            ->where('source_id', $sourceId)
            ->where('status', 'posted')
            ->first();
        if ($existing !== null) {
            return $existing;
        }

        return $this->post($user, [
            'entry_date' => $date,
            'description' => $description,
            'source_type' => $sourceType,
            'source_id' => $sourceId,
            'branch_id' => $branchId,
            'lines' => $lines,
        ]);
    }

    public function reverse(User $user, JournalEntry $entry, ?string $description = null): JournalEntry
    {
        if ($entry->status !== 'posted') {
            throw new ApiException('ENTRY_NOT_REVERSIBLE', 'Only a posted journal can be reversed.', 422);
        }

        return \Illuminate\Support\Facades\DB::transaction(function () use ($user, $entry, $description) {
            $reversal = $this->post($user, [
                'entry_date' => now()->toDateString(),
                'description' => $description ?? 'Reversal of '.$entry->reference,
                'source_type' => 'reversal',
                'source_id' => (int) $entry->id,
                'branch_id' => $entry->branch_id,
                'lines' => $entry->lines->map(fn (JournalLine $line) => [
                    'account_id' => (int) $line->account_id,
                    'debit' => (float) $line->credit,
                    'credit' => (float) $line->debit,
                    'description' => $line->description,
                ])->all(),
            ]);

            $reversal->forceFill(['reversal_of' => (int) $entry->id])->save();
            $entry->forceFill(['status' => 'reversed'])->save();

            AuditLog::record('journal.reversed', 'journal_entry', $entry->id, [
                'reversal' => $reversal->reference,
            ]);

            return $reversal->fresh('lines');
        });
    }

    public function entries(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        return JournalEntry::query()
            ->with(['lines', 'creator'])
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('entry_date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('entry_date', '<=', $filters['to']))
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['account_id']), fn ($q) => $q->whereHas('lines', fn ($q2) => $q2->where('account_id', (int) $filters['account_id'])))
            ->orderByDesc('entry_date')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function trialBalance(?string $from = null, ?string $to = null): array
    {
        // Include reversed entries as well as their reversals so a reversal
        // cancels the original in the trial balance rather than hiding it.
        $query = JournalLine::query()->with('account');

        if ($from !== null) {
            $query->whereHas('entry', fn ($q) => $q->whereDate('entry_date', '>=', $from));
        }
        if ($to !== null) {
            $query->whereHas('entry', fn ($q) => $q->whereDate('entry_date', '<=', $to));
        }

        $rows = $query->get()->groupBy('account_id')->map(function ($lines) {
            $account = $lines->first()->account;

            return [
                'account_id' => (int) $account->id,
                'code' => $account->code,
                'account' => $account->name,
                'type' => $account->type,
                'debit' => round((float) $lines->sum('debit'), 2),
                'credit' => round((float) $lines->sum('credit'), 2),
            ];
        })->sortBy('code')->values()->all();

        $totalDebit = round(array_sum(array_column($rows, 'debit')), 2);
        $totalCredit = round(array_sum(array_column($rows, 'credit')), 2);

        return [
            'period_from' => $from,
            'period_to' => $to,
            'rows' => $rows,
            'total_debit' => $totalDebit,
            'total_credit' => $totalCredit,
            'balanced' => abs($totalDebit - $totalCredit) <= 0.01,
        ];
    }

    public function accountLedger(Account $account, ?string $from = null, ?string $to = null): array
    {
        $entries = JournalLine::query()
            ->with('entry')
            ->where('account_id', $account->id)
            ->when($from, fn ($q) => $q->whereHas('entry', fn ($q2) => $q2->whereDate('entry_date', '>=', $from)))
            ->when($to, fn ($q) => $q->whereHas('entry', fn ($q2) => $q2->whereDate('entry_date', '<=', $to)))
            ->get()
            ->sortBy(fn (JournalLine $line) => [$line->entry->entry_date, $line->id]);

        $balance = 0.0;
        $rows = $entries->map(function (JournalLine $line) use (&$balance, $account) {
            $balance += (float) $line->debit - (float) $line->credit;
            $sign = in_array($account->type, ['asset', 'expense'], true) ? 1 : -1;

            return [
                'id' => (int) $line->id,
                'date' => $line->entry->entry_date?->toDateString(),
                'reference' => $line->entry->reference,
                'description' => $line->description ?? $line->entry->description,
                'debit' => (float) $line->debit,
                'credit' => (float) $line->credit,
                'balance' => round($balance * $sign, 2),
            ];
        })->values()->all();

        return [
            'account' => $account->present(),
            'rows' => $rows,
            'total_debit' => round((float) $entries->sum('debit'), 2),
            'total_credit' => round((float) $entries->sum('credit'), 2),
            'closing_balance' => round($balance * (in_array($account->type, ['asset', 'expense'], true) ? 1 : -1), 2),
        ];
    }
}
