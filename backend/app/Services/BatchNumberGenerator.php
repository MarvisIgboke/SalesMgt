<?php

namespace App\Services;

use App\Support\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Issues human-readable, business-unique batch numbers in the form
 * BAT-YYYYMMDD-0001, incremented atomically per business and day.
 */
class BatchNumberGenerator
{
    public function next(?int $businessId = null): string
    {
        $businessId ??= TenantContext::businessId();
        $date = now()->toDateString();
        $prefix = 'BAT-'.str_replace('-', '', $date).'-';

        for ($attempt = 0; $attempt < 3; $attempt += 1) {
            try {
                $number = DB::transaction(function () use ($businessId, $date, $prefix) {
                    $sequence = DB::table('batch_sequences')
                        ->where('business_id', $businessId)
                        ->where('date', $date)
                        ->lockForUpdate()
                        ->first();

                    if ($sequence === null) {
                        DB::table('batch_sequences')->insert([
                            'business_id' => $businessId,
                            'date' => $date,
                            'last_number' => 1,
                            'created_at' => now(),
                            'updated_at' => now(),
                        ]);
                        $last = 1;
                    } else {
                        $last = (int) $sequence->last_number + 1;
                        DB::table('batch_sequences')->where('id', $sequence->id)->update([
                            'last_number' => $last,
                            'updated_at' => now(),
                        ]);
                    }

                    return $prefix.str_pad((string) $last, 4, '0', STR_PAD_LEFT);
                });

                // Guard against collisions with legacy or manually seeded batch numbers.
                $exists = DB::table('stock_batches')->where('batch_number', $number)->exists()
                    || DB::table('purchase_items')->where('batch_number', $number)->exists();
                if (! $exists) {
                    return $number;
                }
            } catch (QueryException $exception) {
                if ($attempt === 2) {
                    throw $exception;
                }
            }
        }

        return $prefix.str_pad((string) random_int(1000, 9999), 4, '0', STR_PAD_LEFT);
    }
}
