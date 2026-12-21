<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('users')) {
            Schema::table('users', function (Blueprint $table) {
                foreach ([
                    'nin' => 'string',
                    'marital_status' => 'string',
                    'guarantor_name' => 'string',
                    'guarantor_phone' => 'string',
                    'guarantor_address' => 'string',
                ] as $column => $type) {
                    if (! Schema::hasColumn('users', $column)) {
                        $table->{$type}($column)->nullable()->after('sex');
                    }
                }
                if (! Schema::hasColumn('users', 'dob')) {
                    $table->date('dob')->nullable()->after('nin');
                }
                if (! Schema::hasColumn('users', 'address')) {
                    $table->text('address')->nullable()->after('dob');
                }
            });
        }

        if (! Schema::hasTable('staff_documents')) {
            Schema::create('staff_documents', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('staff_id')->constrained('users')->cascadeOnDelete();
                $table->string('title');
                $table->string('path');
                $table->string('original_name')->nullable();
                $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->index('staff_id', 'staff_doc_staff_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('staff_documents');
        if (Schema::hasTable('users')) {
            Schema::table('users', function (Blueprint $table) {
                foreach (['address', 'dob', 'guarantor_address', 'guarantor_phone', 'guarantor_name', 'marital_status', 'nin'] as $column) {
                    if (Schema::hasColumn('users', $column)) {
                        $table->dropColumn($column);
                    }
                }
            });
        }
    }
};
