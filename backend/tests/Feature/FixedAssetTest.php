<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\JournalEntry;
use App\Models\JournalLine;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class FixedAssetTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_asset_is_registered_with_straight_line_depreciation(): void
    {
        [$admin, $headers] = $this->boot();
        $asset = $this->createAsset($admin, $headers);

        $this->assertEquals(12000, $asset['cost']);
        $this->assertEquals(1000, $asset['monthly_depreciation']);
        $this->assertEquals(12000, $asset['net_book_value']);

        $assets = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/fixed-assets')->assertOk()->json('data');
        $this->assertCount(1, $assets);
        $this->assertSame('FA-001', $assets[0]['code']);
    }

    public function test_depreciation_preview_and_run_post_balanced_journal(): void
    {
        [$admin, $headers] = $this->boot();
        $asset = $this->createAsset($admin, $headers);
        $period = now()->startOfMonth()->toDateString();

        $preview = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/fixed-assets/depreciation/preview?period='.$period)
            ->assertOk()->json('data');
        $this->assertCount(1, $preview);
        $this->assertEquals(1000, $preview[0]['amount']);

        $run = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/fixed-assets/depreciation/run', ['period' => $period])
            ->assertOk()->json('data');
        $this->assertEquals(1000, $run['total_amount']);
        $this->assertSame(1, $run['asset_count']);

        $entry = JournalEntry::query()->where('source_type', 'depreciation_run')->firstOrFail();
        $debit = $entry->lines()->where('debit', '>', 0)->firstOrFail();
        $credit = $entry->lines()->where('credit', '>', 0)->firstOrFail();
        $this->assertSame('5600', $debit->account->code);
        $this->assertSame('1510', $credit->account->code);
        $this->assertEquals(1000, (float) $debit->debit);
        $this->assertEquals(1000, (float) $credit->credit);

        $assets = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/fixed-assets')->assertOk()->json('data');
        $this->assertEquals(1000, $assets[0]['accumulated_depreciation']);
        $this->assertEquals(11000, $assets[0]['net_book_value']);
    }

    public function test_running_depreciation_twice_for_a_period_is_idempotent(): void
    {
        [$admin, $headers] = $this->boot();
        $this->createAsset($admin, $headers);
        $period = now()->startOfMonth()->toDateString();

        $first = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/fixed-assets/depreciation/run', ['period' => $period])
            ->assertOk()->json('data');
        $second = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/fixed-assets/depreciation/run', ['period' => $period])
            ->assertOk()->json('data');

        $this->assertSame($first['id'], $second['id']);
        $this->assertSame(1, JournalEntry::query()->where('source_type', 'depreciation_run')->count());
        $this->assertSame(1, \App\Models\DepreciationRun::query()->count());
    }

    public function test_second_month_adds_another_month_of_depreciation(): void
    {
        [$admin, $headers] = $this->boot();
        $this->createAsset($admin, $headers);
        $first = now()->startOfMonth();
        $second = $first->copy()->addMonth()->toDateString();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/fixed-assets/depreciation/run', ['period' => $first->toDateString()])
            ->assertOk();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/fixed-assets/depreciation/run', ['period' => $second])
            ->assertOk();

        $assets = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/fixed-assets')->assertOk()->json('data');
        $this->assertEquals(2000, $assets[0]['accumulated_depreciation']);
        $this->assertEquals(10000, $assets[0]['net_book_value']);
        $this->assertSame(2, JournalEntry::query()->where('source_type', 'depreciation_run')->count());
    }

    public function test_disposal_posts_balanced_journal_and_marks_asset_disposed(): void
    {
        [$admin, $headers] = $this->boot();
        $asset = $this->createAsset($admin, $headers);
        $period = now()->startOfMonth()->toDateString();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/fixed-assets/depreciation/run', ['period' => $period])->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/fixed-assets/{$asset['id']}/dispose", [
                'date' => now()->toDateString(),
                'proceeds' => 11000,
            ])->assertOk()->assertJsonPath('data.status', 'disposed');

        $entry = JournalEntry::query()->where('source_type', 'fixed_asset_disposal')->firstOrFail();
        $this->assertEquals(12000, (float) $entry->lines()->sum('debit'));
        $this->assertEquals(12000, (float) $entry->lines()->sum('credit'));

        $cash = $entry->lines()->whereHas('account', fn ($q) => $q->where('code', '1100'))->firstOrFail();
        $this->assertEquals(11000, (float) $cash->debit);
    }

    public function test_staff_without_permission_cannot_view_assets(): void
    {
        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
        ];

        $this->actingAs($cashier, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/fixed-assets')->assertStatus(403);
    }

    /** @param array<string, string> $headers */
    private function createAsset(User $admin, array $headers): array
    {
        return $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/fixed-assets', [
                'asset_code' => 'FA-001',
                'name' => 'Delivery Van',
                'category' => 'Vehicles',
                'cost' => 12000,
                'residual_value' => 0,
                'useful_life_months' => 12,
                'acquisition_date' => now()->toDateString(),
            ])->assertOk()->json('data');
    }

    /** @return array{0: User, 1: array<string, string>} */
    private function boot(): array
    {
        // Ensure the contra and expense accounts exist before creating assets.
        Account::query()->where('code', '1510')->firstOrFail();
        Account::query()->where('code', '5600')->firstOrFail();

        return [
            User::query()->where('email', 'owner@demo.local')->firstOrFail(),
            [
                'Accept' => 'application/json',
                'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
            ],
        ];
    }
}
