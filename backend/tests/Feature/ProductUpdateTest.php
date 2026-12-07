<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProductUpdateTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_ui_style_product_update(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $this->actingAs($admin, 'sanctum')->withHeaders(['Accept' => 'application/json', 'X-Branch-Id' => '1']);

        $id = $this->postJson('/api/v1/products', [
            'name' => 'Edit Target',
            'category' => 'Beverages',
            'department_id' => 1,
            'cost_price' => 100,
            'selling_price' => 150,
        ])->assertOk()->json('data.id');

        $response = $this->putJson("/api/v1/products/{$id}", [
            'name' => 'Edit Target',
            'sku' => '',
            'brand' => '',
            'category' => 'Beverages',
            'unit' => '',
            'department_id' => 1,
            'cost_price' => 100,
            'selling_price' => 150,
            'tax_rate' => null,
            'low_stock_threshold' => null,
            'requires_expiry' => false,
            'expiry_date' => null,
            'is_active' => true,
        ]);

        $response->dump();
        $response->assertOk();
    }
}
