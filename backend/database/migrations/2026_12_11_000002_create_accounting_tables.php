<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('income_categories', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->string('code')->nullable();
            $table->string('description')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();

            $table->unique(['business_id', 'name']);
        });

        Schema::create('incomes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->string('reference');
            $table->foreignId('income_category_id')->nullable()->constrained()->nullOnDelete();
            $table->string('source')->default('manual');
            $table->string('source_reference')->nullable();
            $table->string('description');
            $table->decimal('amount', 16, 2);
            $table->date('income_date');
            $table->string('status')->default('pending');
            $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('approved_at')->nullable();
            $table->timestamps();

            $table->unique(['business_id', 'reference']);
            $table->index(['business_id', 'status']);
            $table->index(['income_date']);
        });

        Schema::create('income_approvals', function (Blueprint $table) {
            $table->id();
            $table->foreignId('income_id')->constrained()->cascadeOnDelete();
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('decision');
            $table->string('notes')->nullable();
            $table->timestamps();
        });

        Schema::create('accounting_entries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->date('entry_date');
            $table->string('direction');
            $table->string('account_type');
            $table->string('category')->nullable();
            $table->string('reference');
            $table->decimal('amount', 16, 2);
            $table->string('source_type');
            $table->unsignedBigInteger('source_id');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['business_id', 'entry_date']);
            $table->index(['source_type', 'source_id']);
        });

        Schema::table('users', function (Blueprint $table) {
            $table->decimal('salary', 16, 2)->default(0)->after('department_id');
        });

        Schema::table('expenses', function (Blueprint $table) {
            $table->foreignId('staff_id')->nullable()->constrained('users')->nullOnDelete()->after('expense_category_id');
            $table->date('salary_month')->nullable()->after('expense_date');
        });
    }

    public function down(): void
    {
        Schema::table('expenses', function (Blueprint $table) {
            $table->dropConstrainedForeignId('staff_id');
            $table->dropColumn('salary_month');
        });
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('salary');
        });
        Schema::dropIfExists('accounting_entries');
        Schema::dropIfExists('income_approvals');
        Schema::dropIfExists('incomes');
        Schema::dropIfExists('income_categories');
    }
};
