<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('finance_approvals', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->string('subject_type');
            $table->unsignedBigInteger('subject_id');
            $table->string('kind');
            $table->string('status')->default('pending');
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('reason')->nullable();
            $table->string('notes')->nullable();
            $table->json('old_values')->nullable();
            $table->json('new_values')->nullable();
            $table->timestamp('decided_at')->nullable();
            $table->timestamps();

            $table->index(['business_id', 'status']);
            $table->index(['subject_type', 'subject_id']);
        });

        Schema::table('sales', function (Blueprint $table) {
            $table->string('verification_status')->default('pending')->after('status');
            $table->string('receipt_path')->nullable()->after('notes');
        });

        Schema::table('sale_sessions', function (Blueprint $table) {
            $table->string('approval_status')->default('approved')->after('status');
        });

        Schema::table('shifts', function (Blueprint $table) {
            $table->string('approval_status')->default('approved')->after('status');
        });
    }

    public function down(): void
    {
        Schema::table('shifts', function (Blueprint $table) {
            $table->dropColumn('approval_status');
        });
        Schema::table('sale_sessions', function (Blueprint $table) {
            $table->dropColumn('approval_status');
        });
        Schema::table('sales', function (Blueprint $table) {
            $table->dropColumn(['verification_status', 'receipt_path']);
        });
        Schema::dropIfExists('finance_approvals');
    }
};
