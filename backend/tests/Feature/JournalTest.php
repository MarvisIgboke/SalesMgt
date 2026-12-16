<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class JournalTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_chart_of_accounts_is_seeded_by_type(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $headers = $this->headers();

        $accounts = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/accounts')
            ->assertOk()->json('data');

        $this->assertNotEmpty($accounts);
        $this->assertContains('asset', array_column($accounts, 'type'));
        $this->assertContains('income', array_column($accounts, 'type'));
        $cash = collect($accounts)->firstWhere('code', '1100');
        $this->assertSame('Cash', $cash['name']);
    }

    public function test_balanced_journal_posts_and_appears_in_trial_balance(): void
    {
        [$admin, $headers, $cash, $sales] = $this->boot();

        $entry = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'description' => 'Cash sale',
                'entry_date' => now()->toDateString(),
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 1000, 'credit' => 0],
                    ['account_id' => $sales->id, 'debit' => 0, 'credit' => 1000],
                ],
            ])->assertOk()->json('data');

        $this->assertSame('posted', $entry['status']);
        $this->assertEquals(1000, $entry['total_debit']);
        $this->assertEquals(1000, $entry['total_credit']);

        $tb = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/journal/trial-balance')
            ->assertOk()->json('data');

        $this->assertTrue($tb['balanced']);
        $this->assertEquals(1000, $tb['total_debit']);
        $this->assertEquals(1000, $tb['total_credit']);
    }

    public function test_unbalanced_journal_is_rejected(): void
    {
        [$admin, $headers, $cash, $sales] = $this->boot();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 1000],
                    ['account_id' => $sales->id, 'credit' => 900],
                ],
            ])->assertStatus(422)->assertJsonPath('code', 'UNBALANCED_JOURNAL');
    }

    public function test_reversal_cancels_the_original_in_trial_balance(): void
    {
        [$admin, $headers, $cash, $sales] = $this->boot();

        $entryId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 500],
                    ['account_id' => $sales->id, 'credit' => 500],
                ],
            ])->assertOk()->json('data.id');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/journal/{$entryId}/reverse")
            ->assertOk()->assertJsonPath('data.status', 'posted');

        $tb = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/journal/trial-balance')
            ->assertOk()->json('data');

        $this->assertTrue($tb['balanced']);
        $this->assertEquals(1000, $tb['total_debit']);
        $this->assertEquals(1000, $tb['total_credit']);

        $cashRow = collect($tb['rows'])->firstWhere('code', '1100');
        $this->assertEquals(0, round((float) $cashRow['debit'] - (float) $cashRow['credit'], 2));
    }

    public function test_account_ledger_returns_running_balance(): void
    {
        [$admin, $headers, $cash, $sales] = $this->boot();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 750],
                    ['account_id' => $sales->id, 'credit' => 750],
                ],
            ])->assertOk();

        $ledger = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/journal/accounts/{$cash->id}/ledger")
            ->assertOk()->json('data');

        $this->assertCount(1, $ledger['rows']);
        $this->assertEquals(750, $ledger['rows'][0]['balance']);
        $this->assertEquals(750, $ledger['closing_balance']);
    }

    /** @return array{0: User, 1: array<string, string>, 2: Account, 3: Account} */
    private function boot(): array
    {
        return [
            User::query()->where('email', 'owner@demo.local')->firstOrFail(),
            $this->headers(),
            Account::query()->where('code', '1100')->firstOrFail(),
            Account::query()->where('code', '4100')->firstOrFail(),
        ];
    }

    /** @return array<string, string> */
    private function headers(): array
    {
        $branch = \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail();

        return ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
    }
}
