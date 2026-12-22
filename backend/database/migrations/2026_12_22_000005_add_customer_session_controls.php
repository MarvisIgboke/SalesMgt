<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('customer_sessions')) {
            return;
        }

        Schema::table('customer_sessions', function (Blueprint $table) {
            if (! Schema::hasColumn('customer_sessions', 'sale_limit')) {
                $table->decimal('sale_limit', 16, 2)->nullable()->after('title');
            }
            if (! Schema::hasColumn('customer_sessions', 'allowed_department_ids')) {
                $table->json('allowed_department_ids')->nullable()->after('sale_limit');
            }
        });
    }

    public function down(): void
    {
        if (Schema::hasTable('customer_sessions')) {
            Schema::table('customer_sessions', function (Blueprint $table) {
                $table->dropColumn(['sale_limit', 'allowed_department_ids']);
            });
        }
    }
};
