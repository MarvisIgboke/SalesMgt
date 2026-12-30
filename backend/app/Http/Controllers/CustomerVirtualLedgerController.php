<?php

namespace App\Http\Controllers;

use App\Models\CustomerVirtualLedger;
use App\Services\CustomerVirtualLedgerService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class CustomerVirtualLedgerController extends Controller
{
    public function __construct(private readonly CustomerVirtualLedgerService $ledgers)
    {
    }

    public function index(Request $request)
    {
        $this->authorize($request, 'customers.view');

        $paginator = $this->ledgers->list(
            $request->only(['customer_id', 'from', 'to', 'search']),
            min(max((int) $request->query('per_page', 15), 1), 100),
        );

        return ApiResponse::paginator($paginator, map: fn (CustomerVirtualLedger $row) => $row->present());
    }

    public function show(Request $request, int $virtualLedger)
    {
        $this->authorize($request, 'customers.view');

        $ledger = CustomerVirtualLedger::query()->with(['customer', 'branch', 'creator'])->findOrFail($virtualLedger);

        return ApiResponse::success($ledger->present());
    }

    public function store(Request $request)
    {
        $this->authorize($request, 'customers.edit');

        $data = $request->validate([
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'title' => ['nullable', 'string', 'max:150'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'lines' => ['required', 'array', 'min:1'],
            'lines.*.source_type' => ['required', 'string', 'in:ledger,manual'],
            'lines.*.source_id' => ['nullable', 'integer'],
            'lines.*.date' => ['nullable', 'date'],
            'lines.*.type' => ['nullable', 'string', 'max:60'],
            'lines.*.reference' => ['nullable', 'string', 'max:80'],
            'lines.*.description' => ['nullable', 'string', 'max:255'],
            'lines.*.debit' => ['nullable', 'numeric', 'min:0'],
            'lines.*.credit' => ['nullable', 'numeric', 'min:0'],
        ]);

        $ledger = $this->ledgers->create($request->user(), $data);

        return ApiResponse::success($ledger->present(), 'Virtual ledger document created.');
    }

    public function destroy(Request $request, int $virtualLedger)
    {
        $this->authorize($request, 'customers.edit');

        $ledger = CustomerVirtualLedger::query()->findOrFail($virtualLedger);
        $this->ledgers->delete($ledger);

        return ApiResponse::success(null, 'Virtual ledger deleted.');
    }

    private function authorize(Request $request, string $permission): void
    {
        abort_unless($request->user()?->can($permission), 403);
    }
}
