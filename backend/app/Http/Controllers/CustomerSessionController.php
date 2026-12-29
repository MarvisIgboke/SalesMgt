<?php

namespace App\Http\Controllers;

use App\Models\CustomerSession;
use App\Services\CustomerSessionService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class CustomerSessionController extends Controller
{
    public function __construct(private readonly CustomerSessionService $sessions)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('customer_session.view'), 403);

        $filters = $request->only(['customer_id', 'branch_id', 'status', 'from', 'to']);
        $paginator = $this->sessions->list($filters, (int) $request->query('per_page', 15));

        return ApiResponse::paginator($paginator, map: fn (CustomerSession $session) => $session->present());
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('customer_session.open'), 403);

        $data = $request->validate([
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'title' => ['nullable', 'string', 'max:120'],
            'sale_limit' => ['nullable', 'numeric', 'min:0'],
            'allowed_department_ids' => ['nullable', 'array'],
            'allowed_department_ids.*' => ['integer'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        if (isset($data['branch_id']) && ! $request->user()->hasBranchAccess((int) $data['branch_id'])) {
            abort(403, 'You do not have access to this branch.');
        }

        return ApiResponse::success($this->sessions->open($request->user(), $data)->present(), 'Customer session opened.');
    }

    public function show(Request $request, int $session)
    {
        abort_unless($request->user()->can('customer_session.view'), 403);

        $model = CustomerSession::query()->findOrFail($session);

        return ApiResponse::success($this->sessions->detail($model));
    }

    public function eligibleItems(Request $request, int $session)
    {
        abort_unless($request->user()->can('customer_session.view'), 403);

        $model = CustomerSession::query()->findOrFail($session);

        return ApiResponse::success($this->sessions->eligibleItems($model->customer));
    }

    public function attach(Request $request, int $session)
    {
        abort_unless($request->user()->can('customer_session.operate'), 403);

        $data = $request->validate([
            'source_type' => ['required', 'in:sale,payment,manual_charge,refund,deposit'],
            'source_id' => ['required', 'integer'],
        ]);

        $model = CustomerSession::query()->findOrFail($session);

        return ApiResponse::success(
            $this->sessions->attach($request->user(), $model, $data)->present(),
            'Transaction grouped into the session.',
        );
    }

    public function detach(Request $request, int $session, int $item)
    {
        abort_unless($request->user()->can('customer_session.operate'), 403);

        $model = CustomerSession::query()->findOrFail($session);
        $this->sessions->detach($request->user(), $model, $item);

        return ApiResponse::success(null, 'Transaction removed from the session.');
    }

    public function close(Request $request, int $session)
    {
        abort_unless($request->user()->can('customer_session.close'), 403);

        $data = $request->validate(['notes' => ['nullable', 'string', 'max:1000']]);
        $model = CustomerSession::query()->findOrFail($session);

        return ApiResponse::success(
            $this->sessions->close($request->user(), $model, $data['notes'] ?? null)->present(),
            'Customer session closed and report generated.',
        );
    }

    public function reopen(Request $request, int $session)
    {
        abort_unless($request->user()->canAny(['customer_session.reopen', 'shifts.reconcile']), 403);

        $model = CustomerSession::query()->findOrFail($session);

        return ApiResponse::success($this->sessions->reopen($request->user(), $model)->present(), 'Session reopened.');
    }

    public function cancel(Request $request, int $session)
    {
        abort_unless($request->user()->can('customer_session.operate'), 403);

        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);
        $model = CustomerSession::query()->findOrFail($session);

        return ApiResponse::success(
            $this->sessions->cancel($request->user(), $model, $data['reason'])->present(),
            'Session cancelled.',
        );
    }

    public function report(Request $request, int $session)
    {
        abort_unless($request->user()->can('customer_session.view'), 403);

        $model = CustomerSession::query()->findOrFail($session);
        $report = $model->report;

        if ($report === null) {
            return ApiResponse::success(null, 'No report has been generated for this session.');
        }

        return ApiResponse::success($report->present());
    }
}
