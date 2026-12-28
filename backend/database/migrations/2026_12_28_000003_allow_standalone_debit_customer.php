<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('refunds', function (Blueprint $table) {
            $table->foreignId('sale_id')->nullable()->change();
            $table->foreignId('customer_id')->nullable()->after('sale_id')->constrained()->nullOnDelete();
            $table->foreignId('customer_session_id')->nullable()->after('customer_id')->constrained('customer_sessions')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('refunds', function (Blueprint $table) {
            $table->dropConstrainedForeignId('customer_session_id');
            $table->dropConstrainedForeignId('customer_id');
        });
    }
};
