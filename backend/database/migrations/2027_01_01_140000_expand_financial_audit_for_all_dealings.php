<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('financial_audits', function (Blueprint $table) {
            $table->json('categories')->nullable()->after('title');
        });

        Schema::table('financial_audit_lines', function (Blueprint $table) {
            $table->string('source_type')->nullable()->after('financial_audit_id');
            $table->unsignedBigInteger('source_id')->nullable()->after('source_type');
            $table->string('direction')->nullable()->after('source_id');
            $table->string('description')->nullable()->after('counterparty')->after('customer_name');
            $table->string('counterparty')->nullable()->after('description');
            $table->decimal('bank_variance', 16, 2)->nullable()->after('bank_amount');
            $table->timestamp('seen_at')->nullable()->after('reviewed_at');
            $table->foreignId('seen_by')->nullable()->constrained('users')->nullOnDelete()->after('seen_at');
            $table->index(['financial_audit_id', 'source_type', 'source_id'], 'fa_lines_source_idx');
        });

        Schema::table('financial_audit_lines', function (Blueprint $table) {
            $table->dropUnique('financial_audit_lines_financial_audit_id_sale_id_unique');
        });

        Schema::create('financial_audit_variances', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('financial_audit_id')->constrained()->cascadeOnDelete();
            $table->foreignId('financial_audit_line_id')->nullable()->constrained('financial_audit_lines')->cascadeOnDelete();
            $table->string('category');
            $table->string('reference');
            $table->string('description')->nullable();
            $table->string('direction')->nullable();
            $table->decimal('system_amount', 16, 2)->default(0);
            $table->decimal('bank_amount', 16, 2)->nullable();
            $table->decimal('variance', 16, 2)->default(0);
            $table->string('review_status')->default('mismatch');
            $table->date('transaction_date')->nullable();
            $table->text('comment')->nullable();
            $table->foreignId('posted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['business_id', 'created_at'], 'fa_variances_business_date_idx');
            $table->unique(['financial_audit_id', 'financial_audit_line_id'], 'fa_variances_audit_line_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('financial_audit_variances');

        Schema::table('financial_audits', function (Blueprint $table) {
            $table->dropColumn('categories');
        });

        Schema::table('financial_audit_lines', function (Blueprint $table) {
            $table->dropIndex('fa_lines_source_idx');
            $table->dropConstrainedForeignId('seen_by');
            $table->dropColumn(['source_type', 'source_id', 'direction', 'description', 'counterparty', 'bank_variance', 'seen_at']);
            $table->unique(['financial_audit_id', 'sale_id']);
        });
    }
};
