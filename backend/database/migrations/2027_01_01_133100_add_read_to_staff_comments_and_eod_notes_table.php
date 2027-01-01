<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('staff_comments') && ! Schema::hasColumn('staff_comments', 'read_at')) {
            Schema::table('staff_comments', function (Blueprint $table) {
                $table->timestamp('read_at')->nullable()->after('status');
                $table->foreignId('read_by')->nullable()->after('read_at')->constrained('users')->nullOnDelete();
            });
        }

        if (! Schema::hasTable('staff_eod_notes')) {
            Schema::create('staff_eod_notes', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->date('report_date');
                $table->text('note')->nullable();
                $table->timestamps();
                $table->unique(['business_id', 'user_id', 'report_date']);
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('staff_eod_notes')) {
            Schema::dropIfExists('staff_eod_notes');
        }
        if (Schema::hasTable('staff_comments') && Schema::hasColumn('staff_comments', 'read_at')) {
            Schema::table('staff_comments', function (Blueprint $table) {
                $table->dropConstrainedForeignId('read_by');
                $table->dropColumn('read_at');
            });
        }
    }
};
