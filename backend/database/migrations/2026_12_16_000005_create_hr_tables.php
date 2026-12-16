<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('hr_profiles')) {
            Schema::create('hr_profiles', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->string('employee_code')->nullable();
                $table->string('job_title')->nullable();
                $table->string('employment_type')->default('full_time');
                $table->date('hire_date')->nullable();
                $table->date('date_of_birth')->nullable();
                $table->string('sex')->nullable();
                $table->string('marital_status')->nullable();
                $table->string('nationality')->nullable();
                $table->string('address')->nullable();
                $table->string('city')->nullable();
                $table->string('state')->nullable();
                $table->string('postal_code')->nullable();
                $table->string('emergency_contact_name')->nullable();
                $table->string('emergency_contact_phone')->nullable();
                $table->string('next_of_kin_name')->nullable();
                $table->string('next_of_kin_relationship')->nullable();
                $table->text('notes')->nullable();
                $table->timestamps();
                $table->unique(['business_id', 'user_id']);
                $table->unique(['business_id', 'employee_code']);
            });
        }

        if (! Schema::hasTable('hr_attendance')) {
            Schema::create('hr_attendance', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->date('date');
                $table->timestamp('check_in')->nullable();
                $table->timestamp('check_out')->nullable();
                $table->decimal('hours', 8, 2)->default(0);
                $table->boolean('is_late')->default(false);
                $table->string('note')->nullable();
                $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->unique(['user_id', 'date']);
                $table->index(['business_id', 'date']);
            });
        }

        if (! Schema::hasTable('hr_leave_types')) {
            Schema::create('hr_leave_types', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->string('name');
                $table->string('code');
                $table->decimal('annual_days', 6, 1)->default(0);
                $table->boolean('is_paid')->default(true);
                $table->boolean('is_active')->default(true);
                $table->timestamps();
                $table->unique(['business_id', 'code']);
            });
        }

        if (! Schema::hasTable('hr_leave_balances')) {
            Schema::create('hr_leave_balances', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->foreignId('hr_leave_type_id')->constrained('hr_leave_types')->cascadeOnDelete();
                $table->unsignedSmallInteger('year');
                $table->decimal('opening', 8, 1)->default(0);
                $table->decimal('used', 8, 1)->default(0);
                $table->timestamps();
                $table->unique(['user_id', 'hr_leave_type_id', 'year'], 'hr_leave_balance_unique');
            });
        }

        if (! Schema::hasTable('hr_leave_requests')) {
            Schema::create('hr_leave_requests', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->foreignId('hr_leave_type_id')->constrained('hr_leave_types')->cascadeOnDelete();
                $table->date('from_date');
                $table->date('to_date');
                $table->decimal('days', 8, 1)->default(0);
                $table->string('reason')->nullable();
                $table->string('status')->default('pending');
                $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('decided_at')->nullable();
                $table->text('decision_note')->nullable();
                $table->timestamps();
                $table->index(['business_id', 'status']);
                $table->index(['user_id', 'status']);
            });
        }

        if (! Schema::hasTable('hr_payroll_runs')) {
            Schema::create('hr_payroll_runs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->date('month');
                $table->string('reference')->unique();
                $table->string('status')->default('draft');
                $table->foreignId('generated_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('verified_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
                $table->decimal('total_gross', 16, 2)->default(0);
                $table->decimal('total_deductions', 16, 2)->default(0);
                $table->decimal('total_net', 16, 2)->default(0);
                $table->text('notes')->nullable();
                $table->timestamps();
                $table->unique(['business_id', 'month']);
            });
        }

        if (! Schema::hasTable('hr_payroll_lines')) {
            Schema::create('hr_payroll_lines', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('hr_payroll_run_id')->constrained()->cascadeOnDelete();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->decimal('basic', 16, 2)->default(0);
                $table->unsignedSmallInteger('working_days')->default(0);
                $table->unsignedSmallInteger('days_present')->default(0);
                $table->decimal('paid_leave_days', 8, 1)->default(0);
                $table->decimal('unpaid_leave_days', 8, 1)->default(0);
                $table->decimal('overtime_hours', 8, 2)->default(0);
                $table->decimal('overtime_rate', 16, 2)->default(0);
                $table->decimal('overtime_amount', 16, 2)->default(0);
                $table->decimal('bonus', 16, 2)->default(0);
                $table->text('deductions')->nullable();
                $table->decimal('total_deductions', 16, 2)->default(0);
                $table->decimal('net', 16, 2)->default(0);
                $table->text('snapshot')->nullable();
                $table->timestamps();
                $table->unique(['hr_payroll_run_id', 'user_id']);
            });
        }

        if (! Schema::hasTable('hr_documents')) {
            Schema::create('hr_documents', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->string('name');
                $table->string('type')->nullable();
                $table->string('path');
                $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->index(['user_id']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('hr_documents');
        Schema::dropIfExists('hr_payroll_lines');
        Schema::dropIfExists('hr_payroll_runs');
        Schema::dropIfExists('hr_leave_requests');
        Schema::dropIfExists('hr_leave_balances');
        Schema::dropIfExists('hr_leave_types');
        Schema::dropIfExists('hr_attendance');
        Schema::dropIfExists('hr_profiles');
    }
};
