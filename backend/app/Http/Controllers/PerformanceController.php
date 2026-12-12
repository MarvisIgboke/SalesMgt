<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Services\PerformanceService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class PerformanceController extends Controller
{
    public function __construct(private readonly PerformanceService $performance)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('reports.view') || $request->user()->can('dashboard.view'), 403);

        $params = $request->validate([
            'period' => ['nullable', 'in:today,yesterday,week,month,custom'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'branch_id' => ['nullable', 'integer'],
            'department_id' => ['nullable', 'integer'],
            'user_id' => ['nullable', 'integer'],
        ]);

        $report = $this->performance->build($params);

        AuditLog::record('report.performance_generated', 'report', null, [
            'period' => $report['period'],
            'scope' => $report['scope'],
        ]);

        return ApiResponse::success($report);
    }
}
