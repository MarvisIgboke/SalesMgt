<?php

namespace App\Http\Controllers;

use App\Services\PettyCashService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class PettyCashController extends Controller
{
    public function __construct(private readonly PettyCashService $petty)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('petty_cash.view'), 403);

        return ApiResponse::success($this->petty->accounts());
    }

    public function storeAccount(Request $request)
    {
        abort_unless($request->user()->can('petty_cash.manage'), 403);

        $data = $request->validate([
            'code' => ['required', 'string', 'max:20'],
            'name' => ['required', 'string', 'max:120'],
            'branch_id' => ['nullable', 'integer'],
            'custodian_id' => ['nullable', 'integer', 'exists:users,id'],
            'opening_balance' => ['nullable', 'numeric', 'min:0'],
            'float_limit' => ['nullable', 'numeric', 'min:0'],
        ]);

        return ApiResponse::success(
            $this->petty->createAccount($request->user(), $data)->present(),
            'Petty cash float created.',
        );
    }

    public function updateAccount(Request $request, int $account)
    {
        abort_unless($request->user()->can('petty_cash.manage'), 403);

        $model = \App\Models\PettyCashAccount::query()->findOrFail($account);
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:120'],
            'custodian_id' => ['nullable', 'integer', 'exists:users,id'],
            'float_limit' => ['nullable', 'numeric', 'min:0'],
            'status' => ['sometimes', 'in:active,inactive'],
        ]);

        return ApiResponse::success(
            $this->petty->updateAccount($request->user(), $model, $data)->present(),
            'Petty cash float updated.',
        );
    }

    public function transactions(Request $request)
    {
        abort_unless($request->user()->can('petty_cash.view'), 403);

        return ApiResponse::paginator(
            $this->petty->transactions(
                $request->only(['account_id', 'type', 'from', 'to']),
                (int) $request->query('per_page', 15),
            ),
            map: fn (\App\Models\PettyCashTransaction $transaction) => $transaction->present(),
        );
    }

    public function topUp(Request $request, int $account)
    {
        abort_unless($request->user()->can('petty_cash.manage'), 403);

        $data = $request->validate([
            'amount' => ['required', 'numeric', 'min:0.01'],
            'date' => ['nullable', 'date'],
            'description' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->petty->topUp(
                $request->user(),
                \App\Models\PettyCashAccount::query()->findOrFail($account),
                $data,
            )->present(),
            'Float topped up.',
        );
    }

    public function disburse(Request $request, int $account)
    {
        abort_unless($request->user()->can('petty_cash.manage'), 403);

        $data = $request->validate([
            'amount' => ['required', 'numeric', 'min:0.01'],
            'date' => ['nullable', 'date'],
            'category' => ['nullable', 'string', 'max:120'],
            'payee' => ['nullable', 'string', 'max:120'],
            'description' => ['nullable', 'string', 'max:255'],
            'receipt' => ['nullable', 'file', 'max:4096', 'mimes:jpg,jpeg,png,pdf,webp'],
        ]);

        if ($request->hasFile('receipt')) {
            $data['receipt_path'] = '/storage/'.$request->file('receipt')->store('petty-cash-receipts', 'public');
        }

        return ApiResponse::success(
            $this->petty->disburse(
                $request->user(),
                \App\Models\PettyCashAccount::query()->findOrFail($account),
                $data,
            )->present(),
            'Disbursement recorded.',
        );
    }

    public function reconcile(Request $request, int $account)
    {
        abort_unless($request->user()->can('petty_cash.manage'), 403);

        $data = $request->validate([
            'counted_amount' => ['required', 'numeric', 'min:0'],
            'date' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->petty->reconcile(
                $request->user(),
                \App\Models\PettyCashAccount::query()->findOrFail($account),
                $data,
            )->present(),
            'Reconciliation recorded.',
        );
    }

    public function reconciliations(Request $request)
    {
        abort_unless($request->user()->can('petty_cash.view'), 403);

        return ApiResponse::paginator(
            $this->petty->reconciliations(
                $request->only(['account_id', 'from', 'to']),
                (int) $request->query('per_page', 15),
            ),
            map: fn (\App\Models\PettyCashReconciliation $record) => $record->present(),
        );
    }

    public function statement(Request $request, int $account)
    {
        abort_unless($request->user()->can('petty_cash.view'), 403);

        return ApiResponse::success($this->petty->statement(
            \App\Models\PettyCashAccount::query()->findOrFail($account),
            $request->filled('from') ? $request->query('from') : null,
            $request->filled('to') ? $request->query('to') : null,
        ));
    }
}
