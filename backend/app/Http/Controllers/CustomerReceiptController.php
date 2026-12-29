<?php

namespace App\Http\Controllers;

use App\Models\CustomerReceipt;
use App\Services\CustomerReceiptService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class CustomerReceiptController extends Controller
{
    public function __construct(private readonly CustomerReceiptService $receipts)
    {
    }

    public function show(Request $request, int $receipt)
    {
        abort_unless($request->user()->canAny(['customer_invoice.view', 'customer_deposit.view']), 403);

        $model = CustomerReceipt::query()->findOrFail($receipt);

        return ApiResponse::success($model->present());
    }

    public function document(Request $request, int $receipt)
    {
        abort_unless($request->user()->canAny(['customer_invoice.view', 'customer_deposit.view']), 403);

        $model = CustomerReceipt::query()->findOrFail($receipt);

        return ApiResponse::success($this->receipts->document($model));
    }
}
