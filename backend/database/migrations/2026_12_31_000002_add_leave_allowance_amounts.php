<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('hr_leave_types', function (Blueprint $table) {
            $table->decimal('allowance_amount', 12, 2)->default(0)->after('annual_days');
        });

        Schema::table('hr_leave_requests', function (Blueprint $table) {
            $table->decimal('allowance_amount', 12, 2)->nullable()->after('days');
        });
    }

    public function down(): void
    {
        Schema::table('hr_leave_requests', function (Blueprint $table) {
            $table->dropColumn('allowance_amount');
        });
        Schema::table('hr_leave_types', function (Blueprint $table) {
            $table->dropColumn('allowance_amount');
        });
    }
};
