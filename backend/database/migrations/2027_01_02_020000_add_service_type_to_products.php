<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->string('type', 20)->default('product')->after('name');
            $table->index(['business_id', 'type'], 'products_business_type_idx');
        });

        Schema::table('sale_items', function (Blueprint $table) {
            $table->boolean('is_service')->default(false)->after('product_id');
        });
    }

    public function down(): void
    {
        Schema::table('sale_items', function (Blueprint $table) {
            $table->dropColumn('is_service');
        });

        Schema::table('products', function (Blueprint $table) {
            $table->dropIndex('products_business_type_idx');
            $table->dropColumn('type');
        });
    }
};
