<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('suppliers') && ! Schema::hasColumn('suppliers', 'is_active')) {
            Schema::table('suppliers', function (Blueprint $table) {
                $table->boolean('is_active')->default(true)->after('address');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('suppliers') && Schema::hasColumn('suppliers', 'is_active')) {
            Schema::table('suppliers', function (Blueprint $table) {
                $table->dropColumn('is_active');
            });
        }
    }
};
