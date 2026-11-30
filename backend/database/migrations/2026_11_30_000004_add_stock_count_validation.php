<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sale_session_stock_counts', function (Blueprint $table) {
            $table->boolean('stale_snapshot')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('sale_session_stock_counts', function (Blueprint $table) {
            $table->dropColumn('stale_snapshot');
        });
    }
};
