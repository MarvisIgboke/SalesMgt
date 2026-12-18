<?php

namespace App\Http\Controllers;

use App\Models\BankAccount;
use App\Models\BankStatementLine;
use App\Services\BankReconciliationService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class BankReconciliationController extends Controller
{
    public function __construct(private readonly BankReconciliationService $banks)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('bank_reconciliation.view'), 403);

        return ApiResponse::success($this->banks->accounts());
    }

    public function storeAccount(Request $request)
    {
        abort_unless($request->user()->can('bank_reconciliation.manage'), 403);

        $data = $request->validate([
            'code' => ['required', 'string', 'max:20'],
            'name' => ['required', 'string', 'max:120'],
            'account_number' => ['nullable', 'string', 'max:60'],
            'chart_account_id' => ['nullable', 'integer', 'exists:accounts,id'],
            'branch_id' => ['nullable', 'integer'],
            'opening_balance' => ['nullable', 'numeric', 'min:0'],
        ]);

        return ApiResponse::success(
            $this->banks->createAccount($request->user(), $data)->present(),
            'Bank account registered.',
        );
    }

    public function updateAccount(Request $request, int $account)
    {
        abort_unless($request->user()->can('bank_reconciliation.manage'), 403);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:120'],
            'account_number' => ['nullable', 'string', 'max:60'],
            'status' => ['sometimes', 'in:active,inactive'],
        ]);

        return ApiResponse::success(
            $this->banks->updateAccount($request->user(), BankAccount::query()->findOrFail($account), $data)->present(),
            'Bank account updated.',
        );
    }

    public function statementLines(Request $request)
    {
        abort_unless($request->user()->can('bank_reconciliation.view'), 403);

        return ApiResponse::paginator(
            $this->banks->statementLines(
                $request->only(['account_id', 'status', 'from', 'to']),
                (int) $request->query('per_page', 15),
            ),
            map: fn (BankStatementLine $line) => $line->present(),
        );
    }

    public function addLine(Request $request, int $account)
    {
        abort_unless($request->user()->can('bank_reconciliation.manage'), 403);

        $data = $request->validate([
            'date' => ['nullable', 'date'],
            'description' => ['required', 'string', 'max:255'],
            'reference' => ['nullable', 'string', 'max:120'],
            'amount' => ['required', 'numeric'],
        ]);

        return ApiResponse::success(
            $this->banks->addLine($request->user(), BankAccount::query()->findOrFail($account), $data)->present(),
            'Statement line added.',
        );
    }

    public function import(Request $request, int $account)
    {
        abort_unless($request->user()->can('bank_reconciliation.manage'), 403);

        $data = $request->validate([
            'file' => ['required', 'file', 'max:2048', 'mimes:csv,txt'],
        ]);

        return ApiResponse::success(
            $this->banks->importLines($request->user(), BankAccount::query()->findOrFail($account), $request->file('file')),
            'Statement lines imported.',
        );
    }

    public function match(Request $request, int $line)
    {
        abort_unless($request->user()->can('bank_reconciliation.manage'), 403);

        return ApiResponse::success(
            $this->banks->match($request->user(), BankStatementLine::query()->findOrFail($line))->present(),
            'Statement line matched.',
        );
    }

    public function unmatch(Request $request, int $line)
    {
        abort_unless($request->user()->can('bank_reconciliation.manage'), 403);

        return ApiResponse::success(
            $this->banks->unmatch($request->user(), BankStatementLine::query()->findOrFail($line))->present(),
            'Statement line unmatched.',
        );
    }

    public function summary(Request $request, int $account)
    {
        abort_unless($request->user()->can('bank_reconciliation.view'), 403);

        return ApiResponse::success($this->banks->summary(
            BankAccount::query()->findOrFail($account),
            $request->filled('as_of') ? $request->query('as_of') : null,
        ));
    }

    public function reconcile(Request $request, int $account)
    {
        abort_unless($request->user()->can('bank_reconciliation.manage'), 403);

        $data = $request->validate([
            'date' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->banks->reconcile($request->user(), BankAccount::query()->findOrFail($account), $data)->present(),
            'Bank reconciliation recorded.',
        );
    }

    public function reconciliations(Request $request)
    {
        abort_unless($request->user()->can('bank_reconciliation.view'), 403);

        return ApiResponse::paginator(
            $this->banks->reconciliations(
                $request->only(['account_id', 'from', 'to']),
                (int) $request->query('per_page', 15),
            ),
            map: fn (\App\Models\BankReconciliation $record) => $record->present(),
        );
    }
}
