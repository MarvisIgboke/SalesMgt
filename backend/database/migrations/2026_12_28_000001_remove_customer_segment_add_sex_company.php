<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasColumn('customers', 'segment')) {
            Schema::table('customers', function (Blueprint $table) {
                $table->dropColumn('segment');
            });
        }

        Schema::table('customers', function (Blueprint $table) {
            $table->string('sex')->nullable()->after('phone');
            $table->string('company')->nullable()->after('address');
        });
    }

    public function down(): void
    {
        Schema::table('customers', function (Blueprint $table) {
            $table->string('segment')->nullable()->after('credit_limit');
        });

        Schema::table('customers', function (Blueprint $table) {
            $table->dropColumn(['sex', 'company']);
        });
    }
};
