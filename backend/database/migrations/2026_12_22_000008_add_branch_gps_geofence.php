<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('branches')) {
            Schema::table('branches', function (Blueprint $table) {
                if (! Schema::hasColumn('branches', 'latitude')) {
                    $table->decimal('latitude', 10, 7)->nullable()->after('address');
                }
                if (! Schema::hasColumn('branches', 'longitude')) {
                    $table->decimal('longitude', 10, 7)->nullable()->after('latitude');
                }
                if (! Schema::hasColumn('branches', 'allowed_radius_m')) {
                    $table->unsignedInteger('allowed_radius_m')->nullable()->after('longitude');
                }
            });
        }

        if (Schema::hasTable('hr_attendance')) {
            Schema::table('hr_attendance', function (Blueprint $table) {
                if (! Schema::hasColumn('hr_attendance', 'gps_source')) {
                    $table->string('gps_source')->nullable();
                }
                if (! Schema::hasColumn('hr_attendance', 'gps_distance_m')) {
                    $table->decimal('gps_distance_m', 10, 2)->nullable();
                }
                if (! Schema::hasColumn('hr_attendance', 'branch_id')) {
                    $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
                }
            });
        }

        foreach (['shifts', 'sale_sessions', 'sales'] as $tableName) {
            if (! Schema::hasTable($tableName)) {
                continue;
            }
            Schema::table($tableName, function (Blueprint $table) use ($tableName) {
                if (! Schema::hasColumn($tableName, 'gps_lat')) {
                    $table->decimal('gps_lat', 10, 7)->nullable();
                }
                if (! Schema::hasColumn($tableName, 'gps_lng')) {
                    $table->decimal('gps_lng', 10, 7)->nullable();
                }
                if (! Schema::hasColumn($tableName, 'gps_source')) {
                    $table->string('gps_source')->nullable();
                }
                if (! Schema::hasColumn($tableName, 'gps_distance_m')) {
                    $table->decimal('gps_distance_m', 10, 2)->nullable();
                }
            });
        }
    }

    public function down(): void
    {
        foreach (['sales', 'sale_sessions', 'shifts'] as $tableName) {
            if (Schema::hasTable($tableName)) {
                Schema::table($tableName, fn (Blueprint $table) => $table->dropColumn(['gps_lat', 'gps_lng', 'gps_source', 'gps_distance_m']));
            }
        }
        if (Schema::hasTable('hr_attendance')) {
            Schema::table('hr_attendance', fn (Blueprint $table) => $table->dropColumn(['gps_source', 'gps_distance_m', 'branch_id']));
        }
        if (Schema::hasTable('branches')) {
            Schema::table('branches', fn (Blueprint $table) => $table->dropColumn(['latitude', 'longitude', 'allowed_radius_m']));
        }
    }
};
