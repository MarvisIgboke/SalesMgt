<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::dropIfExists('attendance_time_plan_assignments');
        Schema::dropIfExists('user_time_plans');
        Schema::dropIfExists('attendance_time_plans');

        Schema::create('attendance_time_plans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->string('description')->nullable();
            $table->json('workdays');
            $table->decimal('duty_hours', 5, 2);
            $table->time('clock_in_from');
            $table->time('clock_in_to');
            $table->time('clock_out_from');
            $table->time('clock_out_to');
            $table->time('late_after');
            $table->time('early_out_before');
            $table->boolean('is_default')->default(false);
            $table->boolean('is_active')->default(true);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['business_id', 'name']);
            $table->index(['business_id', 'is_active']);
        });

        Schema::create('user_time_plans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('time_plan_id')->constrained('attendance_time_plans')->cascadeOnDelete();
            $table->foreignId('assigned_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['business_id', 'user_id']);
        });

        Schema::create('attendance_time_plan_assignments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('time_plan_id')->nullable()->constrained('attendance_time_plans')->nullOnDelete();
            $table->foreignId('previous_plan_id')->nullable()->constrained('attendance_time_plans')->nullOnDelete();
            $table->foreignId('assigned_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('note')->nullable();
            $table->timestamp('created_at')->useCurrent();
            $table->index(['business_id', 'user_id'], 'attp_assign_user_idx');
        });

        Schema::table('hr_attendance', function (Blueprint $table) {
            $table->foreignId('time_plan_id')->nullable()->after('branch_id')->constrained('attendance_time_plans')->nullOnDelete();
            $table->string('time_plan_name')->nullable()->after('time_plan_id');
            $table->decimal('expected_hours', 5, 2)->nullable()->after('time_plan_name');
            $table->decimal('hours_variance', 6, 2)->nullable()->after('expected_hours');
            $table->boolean('is_early_out')->default(false)->after('is_late');
            $table->unsignedSmallInteger('late_minutes')->default(0)->after('is_early_out');
            $table->unsignedSmallInteger('early_out_minutes')->default(0)->after('late_minutes');
        });
    }

    public function down(): void
    {
        Schema::table('hr_attendance', function (Blueprint $table) {
            $table->dropConstrainedForeignId('time_plan_id');
            $table->dropColumn(['time_plan_name', 'expected_hours', 'hours_variance', 'is_early_out', 'late_minutes', 'early_out_minutes']);
        });
        Schema::dropIfExists('attendance_time_plan_assignments');
        Schema::dropIfExists('user_time_plans');
        Schema::dropIfExists('attendance_time_plans');
    }
};
