<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('staff_salary_adjustments') && ! Schema::hasColumn('staff_salary_adjustments', 'status')) {
            Schema::table('staff_salary_adjustments', function (Blueprint $table) {
                $table->string('status', 20)->default('pending')->after('note');
                $table->foreignId('approved_by')->nullable()->after('status')->constrained('users')->nullOnDelete();
                $table->timestamp('approved_at')->nullable()->after('approved_by');
                $table->string('source_type', 40)->nullable()->after('approved_at');
                $table->unsignedBigInteger('source_id')->nullable()->after('source_type');
                $table->index(['business_id', 'status', 'month']);
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('staff_salary_adjustments') && Schema::hasColumn('staff_salary_adjustments', 'status')) {
            Schema::table('staff_salary_adjustments', function (Blueprint $table) {
                $table->dropIndex(['business_id', 'status', 'month']);
                $table->dropConstrainedForeignId('approved_by');
                $table->dropColumn(['status', 'approved_at', 'source_type', 'source_id']);
            });
        }
    }
};
