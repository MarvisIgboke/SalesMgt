<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\StaffEodService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class StaffEodController extends Controller
{
    public function __construct(private readonly StaffEodService $eod)
    {
    }

    /** Staff picker for managers/finance viewing someone else's EOD. */
    public function staff(Request $request)
    {
        abort_unless($request->user()->canAny(['staff_eod.view_all', 'staff.view']), 403);

        return ApiResponse::success(
            User::query()
                ->where('is_active', true)
                ->with('roles')
                ->orderBy('name')
                ->get()
                ->map(fn (User $user) => [
                    'id' => (int) $user->id,
                    'name' => $user->name,
                    'position' => $user->roles->first()?->name,
                ])->all(),
        );
    }

    public function show(Request $request)
    {
        abort_unless($request->user()->canAny(['staff_eod.view', 'staff_eod.view_all']), 403);

        $targetId = $request->filled('user_id') ? (int) $request->query('user_id') : (int) $request->user()->id;
        abort_unless(
            $targetId === (int) $request->user()->id || $request->user()->can('staff_eod.view_all'),
            403,
        );

        $staff = User::query()->with('roles', 'business')->findOrFail($targetId);
        $date = $request->filled('date') ? (string) $request->query('date') : now()->toDateString();

        return ApiResponse::success($this->eod->build($staff, $date));
    }
}
