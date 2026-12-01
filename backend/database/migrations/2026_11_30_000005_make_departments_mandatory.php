<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Products must always belong to a department. Any legacy product without
     * one is moved to its business's General department before the column is
     * made non-nullable.
     */
    public function up(): void
    {
        $this->backfillProducts();

        Schema::table('products', function (Blueprint $table) {
            $table->dropForeign(['department_id']);
        });

        Schema::table('products', function (Blueprint $table) {
            $table->foreignId('department_id')->nullable(false)->change();
        });

        Schema::table('products', function (Blueprint $table) {
            $table->foreign('department_id')->references('id')->on('departments')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->dropForeign(['department_id']);
        });

        Schema::table('products', function (Blueprint $table) {
            $table->foreignId('department_id')->nullable()->change();
        });

        Schema::table('products', function (Blueprint $table) {
            $table->foreign('department_id')->references('id')->on('departments')->nullOnDelete();
        });
    }

    private function backfillProducts(): void
    {
        $businessIds = DB::table('products')
            ->whereNull('department_id')
            ->distinct()
            ->pluck('business_id');

        foreach ($businessIds as $businessId) {
            $departmentId = DB::table('departments')
                ->where('business_id', $businessId)
                ->where('code', 'GEN')
                ->value('id')
                ?? DB::table('departments')
                    ->where('business_id', $businessId)
                    ->value('id');

            if ($departmentId === null) {
                $departmentId = DB::table('departments')->insertGetId([
                    'business_id' => $businessId,
                    'name' => 'General',
                    'code' => 'GEN',
                    'description' => 'Default department for unclassified products.',
                    'is_active' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            DB::table('products')
                ->where('business_id', $businessId)
                ->whereNull('department_id')
                ->update(['department_id' => $departmentId]);
        }
    }
};
