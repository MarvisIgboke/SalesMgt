<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class CategoryImageTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_category_image_is_returned_and_used_as_product_fallback(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers());

        $category = $this->postJson('/api/v1/product-categories', [
            'name' => 'Image Category',
            'image_url' => '/images/categories/beverages.svg',
        ])->assertOk()->json('data');

        $this->assertSame('/images/categories/beverages.svg', $category['image_url']);

        $product = $this->postJson('/api/v1/products', [
            'name' => 'Fallback Image Product',
            'category' => 'Image Category',
            'department_id' => 1,
            'cost_price' => 100,
            'selling_price' => 150,
        ])->assertOk()->json('data');

        $this->assertNull($product['image_url']);
        $this->assertSame('/images/categories/beverages.svg', $product['category_image_url']);

        $search = $this->getJson('/api/v1/pos/search?q=Fallback%20Image%20Product')
            ->assertOk();

        $this->assertSame(
            '/images/categories/beverages.svg',
            $search->json('data.0.category_image_url'),
        );

        $catalog = $this->getJson('/api/v1/product-categories')->assertOk();
        $found = collect($catalog->json('data'))->firstWhere('name', 'Image Category');
        $this->assertSame('/images/categories/beverages.svg', $found['image_url']);
    }

    public function test_category_image_can_be_uploaded(): void
    {
        Storage::fake('public');

        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers());

        $category = $this->postJson('/api/v1/product-categories', [
            'name' => 'Uploaded Category',
            'image' => UploadedFile::fake()->image('category.jpg'),
        ])->assertOk()->json('data');

        $this->assertNotEmpty($category['image_url']);
        Storage::disk('public')->assertExists(str_replace('/storage/', '', $category['image_url']));
    }

    public function test_category_image_can_be_updated_with_method_spoofing(): void
    {
        Storage::fake('public');

        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers());

        $categoryId = $this->postJson('/api/v1/product-categories', [
            'name' => 'Update Me Category',
        ])->assertOk()->json('data.id');

        $response = $this->post("/api/v1/product-categories/{$categoryId}", [
            '_method' => 'PUT',
            'name' => 'Update Me Category',
            'image' => UploadedFile::fake()->image('category.jpg'),
        ])->assertOk();

        $imageUrl = $response->json('data.image_url');
        $this->assertNotEmpty($imageUrl);
        Storage::disk('public')->assertExists(str_replace('/storage/', '', $imageUrl));
    }

    public function test_product_image_can_be_uploaded_with_method_spoofing(): void
    {
        Storage::fake('public');

        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers());

        $productId = $this->postJson('/api/v1/products', [
            'name' => 'Image Update Product',
            'category' => 'Beverages',
            'department_id' => 1,
            'cost_price' => 100,
            'selling_price' => 150,
        ])->assertOk()->json('data.id');

        $response = $this->post("/api/v1/products/{$productId}", [
            '_method' => 'PUT',
            'name' => 'Image Update Product',
            'image' => UploadedFile::fake()->image('product.jpg'),
        ])->assertOk();

        $imageUrl = $response->json('data.image_url');
        $this->assertNotEmpty($imageUrl);
        Storage::disk('public')->assertExists(str_replace('/storage/', '', $imageUrl));
    }

    /**
     * @return array<string, string>
     */
    private function headers(): array
    {
        return ['Accept' => 'application/json', 'X-Branch-Id' => '1'];
    }
}
