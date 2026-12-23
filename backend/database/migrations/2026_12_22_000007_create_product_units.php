<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('product_units')) {
            Schema::create('product_units', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('product_id')->constrained()->cascadeOnDelete();
                $table->foreignId('unit_id')->nullable()->constrained('units')->nullOnDelete();
                $table->string('name');
                $table->decimal('conversion_factor', 16, 3)->default(1);
                $table->boolean('is_base')->default(false);
                $table->decimal('cost_price', 16, 2)->nullable();
                $table->decimal('selling_price', 16, 2)->nullable();
                $table->string('barcode')->nullable();
                $table->boolean('is_active')->default(true);
                $table->timestamps();

                $table->unique(['business_id', 'product_id', 'name'], 'product_unit_name_unique');
                $table->index(['business_id', 'product_id', 'is_active'], 'product_unit_active_idx');
            });
        }

        // Seed base units from existing product unit names.
        if (Schema::hasColumn('products', 'unit_id')) {
            $products = DB::table('products')->whereNotNull('unit_id')->get(['id', 'business_id', 'unit_id']);
            $units = DB::table('units')->pluck('name', 'id');
            $now = now();
            foreach ($products as $product) {
                $name = $units[$product->unit_id] ?? null;
                if ($name === null) {
                    continue;
                }
                $exists = DB::table('product_units')
                    ->where('product_id', $product->id)->where('name', $name)->exists();
                if (! $exists) {
                    DB::table('product_units')->insert([
                        'business_id' => $product->business_id,
                        'product_id' => $product->id,
                        'unit_id' => $product->unit_id,
                        'name' => $name,
                        'conversion_factor' => 1,
                        'is_base' => true,
                        'is_active' => true,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ]);
                }
            }
        }

        // Demo larger units for Mineral Water 75cl: Bag = 20 bottles, Carton = 12 bottles.
        $water = DB::table('products')->where('sku', 'WTR-75')->first();
        if ($water !== null) {
            $now = now();
            foreach (['Bag' => 20, 'Carton' => 12] as $name => $factor) {
                $unitId = DB::table('units')->where('business_id', $water->business_id)->where('name', $name)->value('id');
                if ($unitId === null) {
                    $unitId = DB::table('units')->insertGetId([
                        'business_id' => $water->business_id, 'name' => $name,
                        'code' => strtoupper(substr($name, 0, 3)),
                        'created_at' => $now, 'updated_at' => $now,
                    ]);
                }
                $exists = DB::table('product_units')->where('product_id', $water->id)->where('name', $name)->exists();
                if (! $exists) {
                    DB::table('product_units')->insert([
                        'business_id' => $water->business_id,
                        'product_id' => $water->id,
                        'unit_id' => $unitId,
                        'name' => $name,
                        'conversion_factor' => $factor,
                        'is_base' => false,
                        'cost_price' => round((float) $water->cost_price * $factor, 2),
                        'selling_price' => round((float) $water->selling_price * $factor, 2),
                        'is_active' => true,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ]);
                }
            }
        }

        if (Schema::hasTable('purchase_items')) {
            Schema::table('purchase_items', function (Blueprint $table) {
                if (! Schema::hasColumn('purchase_items', 'unit_name')) {
                    $table->string('unit_name')->nullable()->after('unit_cost');
                }
                if (! Schema::hasColumn('purchase_items', 'conversion_factor')) {
                    $table->decimal('conversion_factor', 16, 3)->default(1)->after('unit_name');
                }
                if (! Schema::hasColumn('purchase_items', 'base_quantity')) {
                    $table->decimal('base_quantity', 16, 3)->nullable()->after('conversion_factor');
                }
            });
            DB::table('purchase_items')->whereNull('base_quantity')->update([
                'base_quantity' => DB::raw('quantity'),
                'conversion_factor' => 1,
            ]);
        }

        if (Schema::hasTable('sale_items')) {
            Schema::table('sale_items', function (Blueprint $table) {
                if (! Schema::hasColumn('sale_items', 'unit_name')) {
                    $table->string('unit_name')->nullable();
                }
                if (! Schema::hasColumn('sale_items', 'unit_quantity')) {
                    $table->decimal('unit_quantity', 16, 3)->nullable();
                }
                if (! Schema::hasColumn('sale_items', 'conversion_factor')) {
                    $table->decimal('conversion_factor', 16, 3)->default(1);
                }
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('sale_items')) {
            Schema::table('sale_items', fn (Blueprint $table) => $table->dropColumn(['unit_name', 'unit_quantity', 'conversion_factor']));
        }
        if (Schema::hasTable('purchase_items')) {
            Schema::table('purchase_items', fn (Blueprint $table) => $table->dropColumn(['unit_name', 'conversion_factor', 'base_quantity']));
        }
        Schema::dropIfExists('product_units');
    }
};
