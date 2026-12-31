<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class StaffDocumentsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        Storage::fake('public');
    }

    public function test_staff_documents_can_be_listed_filtered_summarized_and_previewed(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $staff = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $headers = ['X-Business-Id' => (string) $admin->business_id, 'X-Requested-With' => 'XMLHttpRequest'];

        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->post("/api/v1/staff/{$staff->id}/documents", [
                'title' => 'National ID', 'file' => UploadedFile::fake()->image('id.png'),
            ])->assertStatus(403);

        $created = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->post("/api/v1/staff/{$staff->id}/documents", [
                'title' => 'National ID', 'file' => UploadedFile::fake()->image('id.png'),
            ])->assertOk()->json('data');
        $this->assertSame('National ID', $created['title']);
        $this->assertStringContainsString('/api/v1/staff-documents/', $created['url']);
        $this->assertGreaterThan(0, (int) $created['size']);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/documents/all')->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/staff/documents/all?user_id={$staff->id}&search=National")
            ->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/documents/all?search=missing')
            ->assertOk()->assertJsonCount(0, 'data');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/documents/summary')
            ->assertOk()
            ->assertJsonPath('data.total_documents', 1)
            ->assertJsonPath('data.total_staff_with_documents', 1)
            ->assertJsonPath('data.total_images', 1)
            ->assertJsonPath('data.total_other_documents', 0);

        \Illuminate\Support\Facades\Auth::forgetGuards();
        $this->get($created['url'])->assertOk()->assertHeader('Content-Type', 'image/png');
    }
}
