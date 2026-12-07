<?php

namespace Tests;

use App\Models\BusinessSetting;
use App\Models\Product;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    /**
     * Minimal explicit stock confirmation payload. Counts are mandatory by
     * default, so feature tests must supply one when opening or closing a
     * sale session.
     *
     * @return array<string, mixed>
     */
    protected function setFinanceMode(string $mode): void
    {
        BusinessSetting::query()->updateOrCreate(
            ['business_id' => 1, 'branch_id' => null, 'setting_key' => 'finance_approval_mode'],
            ['value' => $mode],
        );
    }

    protected function stockConfirmation(): array
    {
        $product = Product::query()->firstOrFail();

        return [
            'lines' => [
                [
                    'product_id' => $product->id,
                    'variant_id' => null,
                    'counted_qty' => 0,
                ],
            ],
        ];
    }
}
