<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Guarantee a single open shift per branch. Closed shifts may share the same
     * business/branch pair, so the unique index is built on a generated column
     * that is NULL unless the shift is open (NULLs are not compared by UNIQUE).
     * The expression approach works on both MySQL and SQLite.
     */
    public function up(): void
    {
        $this->retireDuplicateOpenShifts();

        Schema::table('shifts', function (Blueprint $table) {
            $table->unsignedTinyInteger('open_slot')
                ->nullable()
                ->storedAs("CASE WHEN status = 'open' THEN 1 ELSE NULL END");
            $table->unique(['business_id', 'branch_id', 'open_slot'], 'shifts_one_open_per_branch');
        });
    }

    public function down(): void
    {
        Schema::table('shifts', function (Blueprint $table) {
            $table->dropUnique('shifts_one_open_per_branch');
            $table->dropColumn('open_slot');
        });
    }

    /**
     * Data left behind by the old per-user duplicate check must be retired
     * before the unique index can be created. Keep the most recent shift and
     * close any earlier ones along with their still-open sale sessions.
     */
    private function retireDuplicateOpenShifts(): void
    {
        $groups = DB::table('shifts')
            ->where('status', 'open')
            ->orderBy('id')
            ->get()
            ->groupBy(fn ($shift) => $shift->business_id.':'.$shift->branch_id);

        foreach ($groups as $shifts) {
            if ($shifts->count() < 2) {
                continue;
            }

            $latestId = $shifts->max('id');
            $staleIds = $shifts->where('id', '!=', $latestId)->pluck('id')->all();

            DB::table('sale_sessions')
                ->whereIn('shift_id', $staleIds)
                ->where('status', 'open')
                ->update([
                    'status' => 'closed',
                    'closed_at' => now(),
                    'closing_amount' => DB::raw('expected_cash'),
                    'variance' => 0,
                ]);

            DB::table('shifts')
                ->whereIn('id', $staleIds)
                ->update([
                    'status' => 'closed',
                    'closed_at' => now(),
                    'notes' => 'Closed automatically: duplicate open shift at this branch.',
                ]);
        }
    }
};
