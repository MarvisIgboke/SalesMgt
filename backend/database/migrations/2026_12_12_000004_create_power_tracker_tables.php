<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('power_sources', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->string('name');
            $table->string('code')->nullable();
            $table->string('type')->default('other');
            $table->string('description')->nullable();
            $table->decimal('hourly_cost', 16, 2)->default(0);
            $table->boolean('is_active')->default(true);
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestamps();

            $table->unique(['business_id', 'branch_id', 'name']);
        });

        Schema::create('power_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('power_source_id')->constrained()->cascadeOnDelete();
            $table->timestamp('started_at');
            $table->timestamp('stopped_at')->nullable();
            $table->foreignId('started_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('stopped_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('start_note')->nullable();
            $table->string('stop_note')->nullable();
            $table->string('status')->default('running');
            $table->unsignedInteger('duration_minutes')->default(0);
            $table->timestamps();

            $table->index(['business_id', 'started_at']);
            $table->index(['power_source_id', 'status']);
        });

        Schema::create('power_daily_summaries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('power_source_id')->constrained()->cascadeOnDelete();
            $table->date('date');
            $table->unsignedInteger('total_on_minutes')->default(0);
            $table->unsignedInteger('total_off_minutes')->default(1440);
            $table->unsignedInteger('sessions')->default(0);
            $table->unsignedInteger('longest_on_minutes')->default(0);
            $table->decimal('estimated_cost', 16, 2)->default(0);
            $table->timestamp('computed_at')->nullable();
            $table->timestamps();

            $table->unique(['branch_id', 'power_source_id', 'date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('power_daily_summaries');
        Schema::dropIfExists('power_logs');
        Schema::dropIfExists('power_sources');
    }
};
