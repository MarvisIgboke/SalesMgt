<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\Customer;
use App\Models\CustomerSession;
use App\Models\Refund;
use App\Services\FinanceApprovalService;
use App\Support\ApiResponse;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class DebitCustomerController extends Controller
{
    public function store(Request $request)
    {
        $user = $request->user();
        abort_unless($user->can('sales.refund'), 403);

        $data = $request->validate([
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'customer_session_id' => ['nullable', 'integer', 'exists:customer_sessions,id'],
            'type' => ['required', 'string', Rule::in(['refund_to_customer', 'charge_customer'])],
            'amount' => ['required', 'numeric', 'gt:0'],
            'reason' => ['nullable', 'string', 'max:255'],
        ]);

        $customer = Customer::query()->findOrFail((int) $data['customer_id']);

        $session = isset($data['customer_session_id'])
            ? CustomerSession::query()->findOrFail((int) $data['customer_session_id'])
            : CustomerSession::query()
                ->where('customer_id', $customer->id)
                ->where('status', 'open')
                ->latest('id')
                ->first();

        if ($session === null || (int) $session->customer_id !== (int) $customer->id || $session->status !== 'open') {
            throw new ApiException('NO_OPEN_SESSION', 'Select an open customer session for this customer.', 422);
        }

        $amount = round((float) $data['amount'], 2);
        $reason = $data['reason'] ?? ($data['type'] === 'charge_customer' ? 'Charge Customer' : 'Refund to Customer');

        $debit = DB::transaction(function () use ($user, $customer, $session, $data, $amount, $reason) {
            $debit = Refund::create([
                'business_id' => TenantContext::businessId() ?? (int) $customer->business_id,
                'branch_id' => $session->branch_id,
                'sale_id' => null,
                'customer_id' => $customer->id,
                'customer_session_id' => $session->id,
                'reference' => ReferenceGenerator::make('DBC'),
                'reason' => $reason,
                'type' => $data['type'],
                'total' => $amount,
                'status' => 'pending',
                'created_by' => $user->id,
                'approved_by' => null,
            ]);

            app(FinanceApprovalService::class)->request(
                $user,
                'refund',
                (int) $debit->id,
                FinanceApprovalService::REFUND,
                [
                    'reference' => $debit->reference,
                    'type' => $debit->type,
                    'total' => $amount,
                    'customer' => $customer->name,
                    'session_reference' => $session->reference,
                ],
                [],
                $reason,
            );

            return $debit;
        });

        return ApiResponse::success([
            'id' => $debit->id,
            'reference' => $debit->reference,
            'type' => $debit->type,
            'total' => (float) $debit->total,
            'reason' => $debit->reason,
            'status' => $debit->status,
            'customer_session_id' => $debit->customer_session_id,
        ], 'Debit Customer request recorded; awaiting finance approval.');
    }
}
