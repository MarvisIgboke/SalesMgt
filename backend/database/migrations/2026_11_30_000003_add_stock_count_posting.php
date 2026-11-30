<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sale_session_stock_counts', function (Blueprint $table) {
            $table->timestamp('adjustments_posted_at')->nullable();
            $table->foreignId('adjustments_posted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->json('adjustment_ids')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('sale_session_stock_counts', function (Blueprint $table) {
            $table->dropConstrainedForeignId('adjustments_posted_by');
            $table->dropColumn(['adjustments_posted_at', 'adjustment_ids']);
        });
    }
};
