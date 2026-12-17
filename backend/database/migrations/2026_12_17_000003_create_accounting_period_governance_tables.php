<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('accounting_period_checks')) {
            Schema::create('accounting_period_checks', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->date('period');
                $table->string('code');
                $table->string('title');
                $table->string('description')->nullable();
                $table->boolean('is_mandatory')->default(true);
                $table->string('status')->default('pending');
                $table->foreignId('completed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('completed_at')->nullable();
                $table->string('notes')->nullable();
                $table->timestamps();

                $table->unique(['business_id', 'period', 'code']);
                $table->index(['business_id', 'period']);
            });
        }

        if (! Schema::hasTable('accounting_period_events')) {
            Schema::create('accounting_period_events', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->date('period');
                $table->string('event');
                $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('notes')->nullable();
                $table->json('metadata')->nullable();
                $table->timestamps();

                $table->index(['business_id', 'period']);
            });
        }

        if (Schema::hasTable('accounting_periods') && ! Schema::hasColumn('accounting_periods', 'snapshot')) {
            Schema::table('accounting_periods', function (Blueprint $table) {
                $table->json('snapshot')->nullable();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('accounting_periods') && Schema::hasColumn('accounting_periods', 'snapshot')) {
            Schema::table('accounting_periods', function (Blueprint $table) {
                $table->dropColumn('snapshot');
            });
        }
        Schema::dropIfExists('accounting_period_events');
        Schema::dropIfExists('accounting_period_checks');
    }
};
