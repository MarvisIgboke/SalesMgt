<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('users') && ! Schema::hasColumn('users', 'sex')) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('sex')->nullable()->after('phone');
            });
        }

        if (! Schema::hasTable('staff_announcements')) {
            Schema::create('staff_announcements', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->string('title');
                $table->text('body');
                $table->string('audience')->default('all');
                $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
                $table->foreignId('department_id')->nullable()->constrained()->nullOnDelete();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('published_at')->nullable();
                $table->timestamps();
                $table->index(['business_id', 'audience'], 'staff_ann_business_audience_idx');
            });
        }

        if (! Schema::hasTable('staff_queries')) {
            Schema::create('staff_queries', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('staff_id')->constrained('users')->cascadeOnDelete();
                $table->string('title');
                $table->text('message');
                $table->string('status')->default('open');
                $table->text('response')->nullable();
                $table->foreignId('responded_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('responded_at')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->index(['business_id', 'staff_id'], 'staff_query_business_staff_idx');
            });
        }

        if (! Schema::hasTable('staff_tasks')) {
            Schema::create('staff_tasks', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('staff_id')->constrained('users')->cascadeOnDelete();
                $table->string('title');
                $table->text('description')->nullable();
                $table->date('due_date')->nullable();
                $table->string('status')->default('assigned');
                $table->text('report')->nullable();
                $table->timestamp('submitted_at')->nullable();
                $table->text('review_notes')->nullable();
                $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('reviewed_at')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->index(['business_id', 'staff_id'], 'staff_task_business_staff_idx');
            });
        }

        if (! Schema::hasTable('staff_task_evidences')) {
            Schema::create('staff_task_evidences', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('staff_task_id')->constrained('staff_tasks')->cascadeOnDelete();
                $table->string('path');
                $table->string('original_name')->nullable();
                $table->timestamps();
                $table->index('staff_task_id', 'staff_task_evidence_task_idx');
            });
        }

        if (! Schema::hasTable('staff_comments')) {
            Schema::create('staff_comments', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('staff_id')->constrained('users')->cascadeOnDelete();
                $table->string('type')->default('comment');
                $table->string('title')->nullable();
                $table->text('body');
                $table->string('status')->default('open');
                $table->text('response')->nullable();
                $table->foreignId('responded_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('responded_at')->nullable();
                $table->timestamps();
                $table->index(['business_id', 'staff_id'], 'staff_comment_business_staff_idx');
            });
        }
    }

    public function down(): void
    {
        foreach (['staff_comments', 'staff_task_evidences', 'staff_tasks', 'staff_queries', 'staff_announcements'] as $table) {
            Schema::dropIfExists($table);
        }
        if (Schema::hasTable('users') && Schema::hasColumn('users', 'sex')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('sex');
            });
        }
    }
};
