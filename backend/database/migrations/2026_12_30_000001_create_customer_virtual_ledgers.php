<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('customer_virtual_ledgers')) {
            return;
        }

        Schema::create('customer_virtual_ledgers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $table->string('reference')->unique();
            $table->string('title')->nullable();
            $table->text('notes')->nullable();
            $table->decimal('opening_balance', 16, 2)->default(0);
            $table->decimal('total_debit', 16, 2)->default(0);
            $table->decimal('total_credit', 16, 2)->default(0);
            $table->decimal('closing_balance', 16, 2)->default(0);
            $table->string('balance_type')->default('settled');
            $table->json('lines');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['business_id', 'customer_id'], 'cvl_business_customer_idx');
            $table->index(['business_id', 'created_at'], 'cvl_business_created_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('customer_virtual_ledgers');
    }
};
