<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('audits', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->string('reference');
            $table->foreignId('auditor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->date('audit_date');
            $table->string('status')->default('draft');
            $table->timestamp('system_snapshot_at')->nullable();
            $table->text('general_findings')->nullable();
            $table->text('recommendations')->nullable();
            $table->json('summary')->nullable();
            $table->timestamp('submitted_at')->nullable();
            $table->foreignId('executed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('executed_at')->nullable();
            $table->string('cancel_reason')->nullable();
            $table->timestamps();

            $table->unique(['business_id', 'reference']);
            $table->index(['business_id', 'status']);
        });

        Schema::create('audit_lines', function (Blueprint $table) {
            $table->id();
            $table->foreignId('audit_id')->constrained()->cascadeOnDelete();
            $table->foreignId('product_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->nullOnDelete();
            $table->string('product_name');
            $table->string('sku')->nullable();
            $table->string('category')->nullable();
            $table->decimal('system_qty', 16, 3)->default(0);
            $table->decimal('counted_qty', 16, 3)->nullable();
            $table->decimal('variance_qty', 16, 3)->default(0);
            $table->decimal('unit_cost', 16, 2)->default(0);
            $table->decimal('system_value', 16, 2)->default(0);
            $table->decimal('counted_value', 16, 2)->default(0);
            $table->decimal('variance_value', 16, 2)->default(0);
            $table->string('note')->nullable();
            $table->timestamps();

            $table->unique(['audit_id', 'product_id', 'variant_id']);
        });

        Schema::create('audit_executions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('audit_id')->constrained()->cascadeOnDelete();
            $table->foreignId('audit_line_id')->constrained()->cascadeOnDelete();
            $table->foreignId('stock_adjustment_id')->nullable()->constrained()->nullOnDelete();
            $table->decimal('quantity', 16, 3);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('audit_executions');
        Schema::dropIfExists('audit_lines');
        Schema::dropIfExists('audits');
    }
};
