<?php

namespace App\Http\Controllers;

use App\Models\CustomerDeposit;
use App\Models\CustomerDepositLedgerEntry;
use App\Services\CustomerDepositService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class CustomerDepositController extends Controller
{
    public function __construct(private readonly CustomerDepositService $deposits)
    {
    }

    public function summary(Request $request)
    {
        $this->authorize($request, 'customer_deposit.view');

        return ApiResponse::success($this->deposits->summary($request->only(['customer_id', 'branch_id', 'opened_session_id'])));
    }

    public function sessionSummary(Request $request)
    {
        $this->authorize($request, 'customer_deposit.view');
        $data = $request->validate([
            'customer_session_id' => ['required', 'integer'],
            'customer_id' => ['nullable', 'integer'],
        ]);

        return ApiResponse::success($this->deposits->sessionSummary(
            (int) $data['customer_session_id'],
            isset($data['customer_id']) ? (int) $data['customer_id'] : null,
        ));
    }

    public function index(Request $request)
    {
        $this->authorize($request, 'customer_deposit.view');

        return ApiResponse::paginator(
            $this->deposits->list($request->only(['customer_id', 'branch_id', 'opened_session_id', 'customer_session_id', 'status', 'search', 'from', 'to']), (int) $request->query('per_page', 15)),
            map: fn (CustomerDeposit $deposit) => $deposit->present(),
        );
    }

    public function show(Request $request, int $deposit)
    {
        $this->authorize($request, 'customer_deposit.view');

        $model = CustomerDeposit::query()->with(['customer', 'branch', 'openedSession', 'creator'])->findOrFail($deposit);

        return ApiResponse::success($model->present(true));
    }

    public function store(Request $request)
    {
        $this->authorize($request, 'customer_deposit.create');
        $data = $request->validate([
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'customer_session_id' => ['nullable', 'integer', 'exists:customer_sessions,id'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'method' => ['nullable', 'string', 'max:30'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        if (isset($data['branch_id']) && ! $request->user()->hasBranchAccess((int) $data['branch_id'])) {
            abort(403, 'You do not have access to this branch.');
        }

        return ApiResponse::success(
            $this->deposits->create($request->user(), $data)->present(true),
            'Deposit recorded and receipt issued.',
        );
    }

    public function deduct(Request $request, int $deposit)
    {
        $this->authorize($request, 'customer_deposit.deduct');
        $data = $request->validate([
            'amount' => ['required', 'numeric', 'min:0.01'],
            'customer_session_id' => ['nullable', 'integer', 'exists:customer_sessions,id'],
            'sale_id' => ['nullable', 'integer', 'exists:sales,id'],
            'description' => ['nullable', 'string', 'max:255'],
        ]);

        $model = CustomerDeposit::query()->findOrFail($deposit);
        $entry = $this->deposits->deduct($request->user(), $model, $data);

        return ApiResponse::success($entry->present(), 'Deposit deduction applied.');
    }

    public function refund(Request $request, int $deposit)
    {
        $this->authorize($request, 'customer_deposit.refund');
        $data = $request->validate([
            'amount' => ['required', 'numeric', 'min:0.01'],
            'customer_session_id' => ['nullable', 'integer', 'exists:customer_sessions,id'],
            'description' => ['nullable', 'string', 'max:255'],
        ]);

        $model = CustomerDeposit::query()->findOrFail($deposit);
        [$entry, $receipt] = $this->deposits->refund($request->user(), $model, $data);

        return ApiResponse::success([
            'entry' => $entry->present(),
            'receipt_id' => (int) $receipt->id,
            'receipt_reference' => $receipt->reference,
        ], 'Deposit refunded and receipt issued.');
    }

    public function receipt(Request $request, int $deposit)
    {
        $this->authorize($request, 'customer_deposit.view');

        $deposit = CustomerDeposit::query()->findOrFail($deposit);
        $receipt = $this->deposits->receipt($request->user(), $deposit);

        return ApiResponse::success([
            'id' => $receipt->id,
            'reference' => $receipt->reference,
        ], 'Receipt ready.');
    }

    public function ledger(Request $request)
    {
        $this->authorize($request, 'customer_deposit.view');

        return ApiResponse::paginator(
            $this->deposits->ledger($request->only(['customer_deposit_id', 'customer_id', 'customer_session_id', 'type', 'from', 'to']), (int) $request->query('per_page', 20)),
            map: fn (CustomerDepositLedgerEntry $entry) => $entry->present(),
        );
    }

    private function authorize(Request $request, string ...$permissions): void
    {
        $user = $request->user();
        abort_unless(collect($permissions)->contains(fn (string $permission) => $user->can($permission)), 403);
    }
}
