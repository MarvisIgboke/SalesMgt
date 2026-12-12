<?php

namespace Tests\Feature;

use App\Models\Expense;
use App\Models\Income;
use App\Models\IncomeCategory;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class EvidenceUploadTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        Storage::fake('public');
    }

    public function test_income_evidence_upload_is_stored_and_returned(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $category = IncomeCategory::query()->where('name', 'Other Income')->firstOrFail();

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->post('/api/v1/incomes', [
                'income_category_id' => $category->id,
                'description' => 'With evidence',
                'amount' => 250,
                'receipt' => UploadedFile::fake()->image('income.png'),
            ])->assertOk();

        $path = $response->json('data.receipt_path');
        $this->assertNotEmpty($path);
        Storage::disk('public')->assertExists(str_replace('/storage/', '', $path));
    }

    public function test_expense_evidence_upload_is_stored_and_returned(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->post('/api/v1/expenses', [
                'description' => 'With receipt',
                'amount' => 150,
                'receipt' => UploadedFile::fake()->image('expense.png'),
            ])->assertOk();

        $path = $response->json('data.receipt_path');
        $this->assertNotEmpty($path);
        Storage::disk('public')->assertExists(str_replace('/storage/', '', $path));
        $this->assertSame($path, Expense::query()->findOrFail($response->json('data.id'))->receipt_path);
    }

    public function test_staff_photo_upload_is_stored(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->post('/api/v1/staff', [
                'name' => 'Photo Staff',
                'email' => 'photo@demo.local',
                'password' => 'password123',
                'salary' => 100000,
                'image' => UploadedFile::fake()->image('staff.png'),
            ])->assertOk();

        $path = $response->json('data.avatar_url');
        $this->assertNotEmpty($path);
        Storage::disk('public')->assertExists(str_replace('/storage/', '', $path));
    }

    /**
     * @return array<string, string>
     */
    private function headers(): array
    {
        return ['Accept' => 'application/json', 'X-Branch-Id' => '1'];
    }
}
