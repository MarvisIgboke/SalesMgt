<?php

namespace App\Http\Controllers;

use App\Models\Account;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class AccountController extends Controller
{
    public function index(Request $request)
    {
        abort_unless($request->user()->canAny(['accounting.view', 'journal.view']), 403);

        return ApiResponse::success(
            Account::query()
                ->when($request->filled('type'), fn ($q) => $q->where('type', $request->query('type')))
                ->when($request->filled('is_active'), fn ($q) => $q->where('is_active', (bool) $request->query('is_active')))
                ->orderBy('code')
                ->get()
                ->map(fn (Account $account) => $account->present())
                ->all(),
        );
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('journal.post'), 403);

        $data = $request->validate([
            'code' => ['required', 'string', 'max:20'],
            'name' => ['required', 'string', 'max:120'],
            'type' => ['required', 'in:asset,liability,equity,income,expense'],
            'parent_id' => ['nullable', 'integer', 'exists:accounts,id'],
            'description' => ['nullable', 'string', 'max:255'],
        ]);

        $account = Account::create(array_merge($data, [
            'business_id' => \App\Support\TenantContext::businessId(),
            'is_active' => true,
            'is_system' => false,
        ]));

        return ApiResponse::success($account->present(), 'Account created.');
    }

    public function update(Request $request, int $account)
    {
        abort_unless($request->user()->can('journal.post'), 403);

        $model = Account::query()->findOrFail($account);
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:120'],
            'description' => ['nullable', 'string', 'max:255'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $model->fill($data)->save();

        return ApiResponse::success($model->present(), 'Account updated.');
    }
}
