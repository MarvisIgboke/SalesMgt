<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\StaffEodService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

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
        $report = $this->eod->build($staff, $date);
        $report['note'] = $this->noteFor($targetId, $date);

        return ApiResponse::success($report);
    }

    public function saveNote(Request $request)
    {
        abort_unless($request->user()->canAny(['staff_eod.view', 'staff_eod.view_all']), 403);
        $data = $request->validate([
            'user_id' => ['nullable', 'integer', 'exists:users,id'],
            'date' => ['required', 'date'],
            'note' => ['nullable', 'string', 'max:5000'],
        ]);
        $targetId = isset($data['user_id']) ? (int) $data['user_id'] : (int) $request->user()->id;
        abort_unless($targetId === (int) $request->user()->id || $request->user()->can('staff_eod.view_all'), 403);

        if (! Schema::hasTable('staff_eod_notes')) {
            return ApiResponse::success(['note' => $data['note'] ?? null], 'Note saved.');
        }

        DB::table('staff_eod_notes')->updateOrInsert(
            ['business_id' => (int) $request->user()->business_id, 'user_id' => $targetId, 'report_date' => $data['date']],
            ['note' => $data['note'] ?? null, 'updated_at' => now(), 'created_at' => now()],
        );

        return ApiResponse::success(['note' => $data['note'] ?? null, 'date' => $data['date']], 'EOD note saved.');
    }

    private function noteFor(int $userId, string $date): ?string
    {
        if (! Schema::hasTable('staff_eod_notes')) return null;
        $row = DB::table('staff_eod_notes')->where('user_id', $userId)->whereDate('report_date', $date)->first();

        return $row->note ?? null;
    }
}
