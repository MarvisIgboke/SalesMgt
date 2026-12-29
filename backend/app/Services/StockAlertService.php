<?php

namespace App\Services;

use App\Models\Notification;
use App\Models\User;
use Illuminate\Support\Carbon;

/**
 * Emits in-app alerts for products that are expired or past their freshness
 * window. Alerts are deduplicated per product/branch/day so repeated page
 * loads do not flood the notification centre.
 */
class StockAlertService
{
    public function sync(array $rows, ?int $branchId): void
    {
        foreach ($rows as $row) {
            if (! empty($row['expired'])) {
                $this->notify(
                    (int) $row['product_id'],
                    (string) $row['product_name'],
                    'inventory.product_expired',
                    'Expired stock still on hand',
                    sprintf('%s has stock past its expiry date.', $row['product_name']),
                    'expired',
                    $branchId,
                );
            }

            if (! empty($row['freshness_expired'])) {
                $this->notify(
                    (int) $row['product_id'],
                    (string) $row['product_name'],
                    'inventory.freshness_overdue',
                    'Product past freshness window',
                    sprintf(
                        '%s was stocked %s ago and has exceeded its %d-day freshness window.',
                        $row['product_name'],
                        isset($row['stock_age_days']) ? $row['stock_age_days'].' days' : 'some time',
                        (int) ($row['freshness_days'] ?? 0),
                    ),
                    'freshness',
                    $branchId,
                );
            }
        }
    }

    private function notify(
        int $productId,
        string $productName,
        string $type,
        string $title,
        string $body,
        string $kind,
        ?int $branchId,
    ): void {
        $key = sprintf('%s:%d:%d:%s', $kind, $productId, $branchId ?? 0, now()->toDateString());

        $recipients = User::query()
            ->where('is_active', true)
            ->where('business_id', \App\Support\TenantContext::businessId())
            ->get()
            ->filter(fn (User $user) => $user->can('inventory.view') || $user->can('products.view'))
            ->filter(fn (User $user) => $branchId === null || $user->hasBranchAccess($branchId));

        foreach ($recipients as $user) {
            $exists = Notification::query()
                ->where('user_id', $user->id)
                ->where('type', $type)
                ->where('data->alert_key', $key)
                ->exists();

            if ($exists) {
                continue;
            }

            Notification::notify(
                (int) $user->id,
                $type,
                $title,
                $body,
                [
                    'alert_key' => $key,
                    'product_id' => $productId,
                    'product_name' => $productName,
                    'branch_id' => $branchId,
                    'observed_at' => Carbon::now()->toIso8601String(),
                ],
                $branchId,
            );
        }
    }
}
