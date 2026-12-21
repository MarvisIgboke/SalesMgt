<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('staff_documents') && ! Schema::hasColumn('staff_documents', 'mime')) {
            Schema::table('staff_documents', function (Blueprint $table) {
                $table->string('mime')->nullable()->after('original_name');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('staff_documents') && Schema::hasColumn('staff_documents', 'mime')) {
            Schema::table('staff_documents', function (Blueprint $table) {
                $table->dropColumn('mime');
            });
        }
    }
};
