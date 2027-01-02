<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('staff_bank_accounts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('account_name');
            $table->string('account_number');
            $table->string('bank_name');
            $table->string('bank_code')->nullable();
            $table->string('branch_name')->nullable();
            $table->string('swift_code')->nullable();
            $table->boolean('is_primary')->default(true);
            $table->string('status')->default('pending_verification');
            $table->foreignId('verified_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('verified_at')->nullable();
            $table->text('verification_note')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['business_id', 'user_id'], 'staff_bank_business_user_idx');
            $table->index(['business_id', 'status'], 'staff_bank_business_status_idx');
        });

        Schema::create('staff_bank_instructions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('hr_payroll_run_id')->nullable()->constrained()->nullOnDelete();
            $table->string('reference');
            $table->string('month', 7);
            $table->foreignId('generated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->unsignedInteger('row_count')->default(0);
            $table->unsignedInteger('exception_count')->default(0);
            $table->decimal('total_payable', 16, 2)->default(0);
            $table->json('payload')->nullable();
            $table->timestamps();

            $table->index(['business_id', 'month'], 'staff_bank_instruction_month_idx');
            $table->unique(['business_id', 'reference'], 'staff_bank_instruction_ref_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('staff_bank_instructions');
        Schema::dropIfExists('staff_bank_accounts');
    }
};
