<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Sale;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StaffActivityTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_staff_activity_lists_and_summary_respect_date_and_staff_filters(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $headers = ['X-Business-Id' => (string) $admin->business_id, 'X-Requested-With' => 'XMLHttpRequest'];

        $shift = Shift::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'reference' => 'SHF-STAFF-1',
            'user_id' => $cashier->id,
            'status' => 'closed',
            'assigned_user_ids' => [$cashier->id],
            'opened_at' => now()->subDay(),
            'opening_cash' => 0,
            'expected_cash' => 0,
        ]);
        SaleSession::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'shift_id' => $shift->id,
            'user_id' => $cashier->id,
            'reference' => 'SES-STAFF-1',
            'status' => 'closed',
            'opened_at' => now()->subDay(),
            'opening_balance' => 0,
            'expected_cash' => 0,
        ]);
        $sale = Sale::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'shift_id' => $shift->id,
            'user_id' => $cashier->id,
            'reference' => 'SAL-STAFF-1',
            'status' => 'completed',
            'subtotal' => 100,
            'tax_total' => 0,
            'discount_total' => 0,
            'total' => 100,
            'currency' => 'NGN',
            'payment_status' => 'paid',
            'paid_amount' => 100,
        ]);
        $sale->forceFill(['created_at' => now()->subDay()])->save();
        Sale::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'user_id' => $admin->id,
            'reference' => 'SAL-STAFF-2',
            'status' => 'cancelled',
            'subtotal' => 500,
            'tax_total' => 0,
            'discount_total' => 0,
            'total' => 500,
            'currency' => 'NGN',
            'payment_status' => 'unpaid',
            'paid_amount' => 0,
        ]);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/activity/summary')
            ->assertOk()
            ->assertJsonPath('data.total_sales_amount', 100)
            ->assertJsonPath('data.total_sales_count', 1)
            ->assertJsonPath('data.total_shifts', 1)
            ->assertJsonPath('data.total_sale_sessions', 1);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/activity/sales')
            ->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.reference', 'SAL-STAFF-1');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/activity/shifts')
            ->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.reference', 'SHF-STAFF-1');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/activity/sessions')
            ->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.reference', 'SES-STAFF-1');

        // Date range + staff filters narrow all sections and summary consistently.
        $query = '?from='.now()->subDays(3)->toDateString().'&to='.now()->subDays(3)->toDateString().'&user_id='.$cashier->id;
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/activity/summary'.$query)
            ->assertOk()
            ->assertJsonPath('data.total_sales_amount', 0)
            ->assertJsonPath('data.total_sales_count', 0)
            ->assertJsonPath('data.total_shifts', 0)
            ->assertJsonPath('data.total_sale_sessions', 0);

        $today = '?from='.now()->toDateString().'&to='.now()->toDateString().'&user_id='.$cashier->id;
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/activity/sales'.$today)
            ->assertOk()->assertJsonCount(0, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/activity/shifts'.$today)
            ->assertOk()->assertJsonCount(0, 'data');
    }
}
