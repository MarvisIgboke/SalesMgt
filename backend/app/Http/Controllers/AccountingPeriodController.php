<?php

namespace App\Http\Controllers;

use App\Services\AccountingPeriodService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class AccountingPeriodController extends Controller
{
    public function __construct(private readonly AccountingPeriodService $periods)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        return ApiResponse::success($this->periods->calendar());
    }

    public function checklist(Request $request)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        return ApiResponse::success($this->periods->checklist((string) $request->query('period')));
    }

    public function completeCheck(Request $request)
    {
        abort_unless($request->user()->can('journal.close'), 403);

        $data = $request->validate([
            'period' => ['required', 'date'],
            'code' => ['required', 'string', 'max:60'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->periods->completeCheck($request->user(), $data['period'], $data['code'], $data['notes'] ?? null),
            'Check completed.',
        );
    }

    public function reopenCheck(Request $request)
    {
        abort_unless($request->user()->can('journal.close'), 403);

        $data = $request->validate([
            'period' => ['required', 'date'],
            'code' => ['required', 'string', 'max:60'],
        ]);

        return ApiResponse::success(
            $this->periods->reopenCheck($request->user(), $data['period'], $data['code']),
            'Check reopened.',
        );
    }

    public function completeAllChecks(Request $request)
    {
        abort_unless($request->user()->can('journal.close'), 403);

        $data = $request->validate(['period' => ['required', 'date']]);

        return ApiResponse::success(
            $this->periods->completeAllChecks($request->user(), $data['period']),
            'All checks completed.',
        );
    }

    public function events(Request $request)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        return ApiResponse::success($this->periods->events((string) $request->query('period')));
    }

    public function close(Request $request)
    {
        abort_unless($request->user()->can('journal.close'), 403);

        $data = $request->validate([
            'period' => ['required', 'date'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->periods->close($request->user(), $data['period'], $data['notes'] ?? null)->present(),
            'Accounting period closed.',
        );
    }

    public function reopen(Request $request)
    {
        abort_unless($request->user()->can('journal.close'), 403);

        $data = $request->validate([
            'period' => ['required', 'date'],
            'reason' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->periods->reopen($request->user(), $data['period'], $data['reason'] ?? null)->present(),
            'Accounting period reopened.',
        );
    }
}
