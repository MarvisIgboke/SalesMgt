<?php

namespace App\Http\Controllers;

use App\Models\Account;
use App\Models\JournalEntry;
use App\Services\JournalService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class JournalController extends Controller
{
    public function __construct(private readonly JournalService $journal)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        return ApiResponse::paginator(
            $this->journal->entries(
                $request->only(['from', 'to', 'status', 'account_id']),
                (int) $request->query('per_page', 15),
            ),
            map: fn (JournalEntry $entry) => $entry->present(),
        );
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('journal.post'), 403);

        $data = $request->validate([
            'entry_date' => ['nullable', 'date'],
            'description' => ['nullable', 'string', 'max:255'],
            'branch_id' => ['nullable', 'integer'],
            'lines' => ['required', 'array', 'min:2'],
            'lines.*.account_id' => ['required', 'integer', 'exists:accounts,id'],
            'lines.*.debit' => ['nullable', 'numeric', 'min:0'],
            'lines.*.credit' => ['nullable', 'numeric', 'min:0'],
            'lines.*.description' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->journal->post($request->user(), $data)->present(true),
            'Journal posted.',
        );
    }

    public function show(Request $request, int $entry)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        return ApiResponse::success(
            JournalEntry::query()->with('lines.account')->findOrFail($entry)->present(true)
        );
    }

    public function reverse(Request $request, int $entry)
    {
        abort_unless($request->user()->can('journal.reverse'), 403);

        $data = $request->validate(['description' => ['nullable', 'string', 'max:255']]);

        return ApiResponse::success(
            $this->journal->reverse($request->user(), JournalEntry::query()->findOrFail($entry), $data['description'] ?? null)->present(true),
            'Journal reversed.',
        );
    }

    public function trialBalance(Request $request)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        return ApiResponse::success($this->journal->trialBalance(
            $request->filled('from') ? $request->query('from') : null,
            $request->filled('to') ? $request->query('to') : null,
        ));
    }

    public function balanceSheet(Request $request)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        return ApiResponse::success($this->journal->balanceSheet(
            $request->filled('as_of') ? $request->query('as_of') : null,
        ));
    }

    public function profitAndLoss(Request $request)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        return ApiResponse::success($this->journal->profitAndLoss(
            $request->filled('from') ? $request->query('from') : null,
            $request->filled('to') ? $request->query('to') : null,
        ));
    }

    public function generalLedger(Request $request)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        return ApiResponse::success($this->journal->generalLedger(
            $request->filled('from') ? $request->query('from') : null,
            $request->filled('to') ? $request->query('to') : null,
        ));
    }

    public function accountLedger(Request $request, int $account)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        return ApiResponse::success($this->journal->accountLedger(
            Account::query()->findOrFail($account),
            $request->filled('from') ? $request->query('from') : null,
            $request->filled('to') ? $request->query('to') : null,
        ));
    }
}
