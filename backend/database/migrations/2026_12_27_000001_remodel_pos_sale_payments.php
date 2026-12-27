<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Payment-first POS: one payment record per tender, 1 payment -> 1 receipt, sale only references receipts. */
    public function up(): void
    {
        Schema::table('payments', function (Blueprint $table) {
            if (! Schema::hasColumn('payments', 'source')) {
                $table->string('source')->default('pos_sale')->after('method');
            }
            if (! Schema::hasColumn('payments', 'payment_group_id')) {
                $table->unsignedBigInteger('payment_group_id')->nullable()->after('source');
            }
            if (! Schema::hasColumn('payments', 'customer_deposit_id')) {
                $table->foreignId('customer_deposit_id')->nullable()->constrained()->nullOnDelete()->after('customer_id');
            }
            if (! Schema::hasColumn('payments', 'notes')) {
                $table->string('notes')->nullable()->after('bank_reference');
            }
            if (! Schema::hasColumn('payments', 'currency')) {
                $table->string('currency', 8)->default('NGN')->after('amount');
            }
        });

        $this->addUniqueIfMissing('payments', ['business_id', 'client_request_id'], 'payments_business_client_request_unique');
        $this->addIndexIfMissing('payments', 'payment_group_id', 'payments_group_index');

        if (! Schema::hasTable('sale_receipts')) {
            Schema::create('sale_receipts', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
                $table->foreignId('payment_id')->constrained('payments')->cascadeOnDelete();
                // Reference only: a sale is never tied to a specific receipt.
                $table->foreignId('sale_id')->nullable()->constrained('sales')->nullOnDelete();
                $table->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
                $table->string('reference');
                $table->date('receipt_date');
                $table->decimal('amount', 16, 2);
                $table->string('method');
                $table->string('currency', 8)->default('NGN');
                $table->string('status')->default('issued');
                $table->foreignId('issued_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('issued_at')->nullable();
                $table->json('snapshot')->nullable();
                $table->foreignId('replaces_receipt_id')->nullable()->constrained('sale_receipts')->nullOnDelete();
                $table->foreignId('voided_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('voided_at')->nullable();
                $table->timestamps();

                $table->unique(['business_id', 'reference']);
                $table->unique(['business_id', 'payment_id'], 'sale_receipts_payment_unique');
                $table->index('sale_id');
            });
        }

        Schema::table('payment_allocations', function (Blueprint $table) {
            if (! Schema::hasColumn('payment_allocations', 'notes')) {
                $table->string('notes')->nullable();
            }
        });
        $this->addUniqueIfMissing('payment_allocations', ['payment_id', 'sale_id'], 'payment_allocations_payment_sale_unique');

        Schema::table('customer_transactions', function (Blueprint $table) {
            if (! Schema::hasColumn('customer_transactions', 'pos_payment_id')) {
                $table->unsignedBigInteger('pos_payment_id')->nullable()->after('payment_id');
            }
        });
        $this->addIndexIfMissing('customer_transactions', 'pos_payment_id', 'customer_tx_pos_payment_index');

        $this->backfillLegacySales();
    }

    public function down(): void
    {
        Schema::dropIfExists('sale_receipts');

        foreach ([
            ['customer_transactions', 'pos_payment_id'],
            ['payment_allocations', 'notes'],
            ['payments', 'currency'],
            ['payments', 'notes'],
            ['payments', 'customer_deposit_id'],
            ['payments', 'payment_group_id'],
            ['payments', 'source'],
        ] as [$table, $column]) {
            if (Schema::hasColumn($table, $column)) {
                Schema::table($table, fn (Blueprint $blueprint) => $blueprint->dropColumn($column));
            }
        }

        foreach ([
            ['customer_transactions', 'customer_tx_pos_payment_index'],
            ['payments', 'payments_group_index'],
        ] as [$table, $index]) {
            if ($this->hasIndex($table, $index)) {
                Schema::table($table, fn (Blueprint $blueprint) => $blueprint->dropIndex($index));
            }
        }

        foreach ([
            ['payment_allocations', 'payment_allocations_payment_sale_unique'],
            ['payments', 'payments_business_client_request_unique'],
        ] as [$table, $index]) {
            if ($this->hasIndex($table, $index)) {
                Schema::table($table, fn (Blueprint $blueprint) => $blueprint->dropUnique($index));
            }
        }
    }

    private function backfillLegacySales(): void
    {
        $sales = DB::table('sales')->whereIn('status', ['completed', 'verified'])->orderBy('id')->get();

        foreach ($sales as $sale) {
            $existing = DB::table('payments')->where('sale_id', $sale->id)->get();
            $confirmed = $existing->where('status', 'confirmed')->values();

            if ($confirmed->isEmpty()) {
                $state = is_string($sale->approval_state ?? null) ? json_decode($sale->approval_state, true) : ($sale->approval_state ?? []);
                $method = $state['method'] ?? ($sale->payment_status === 'credit' ? 'credit' : 'cash');

                $paymentId = DB::table('payments')->insertGetId([
                    'business_id' => $sale->business_id,
                    'branch_id' => $sale->branch_id,
                    'sale_id' => $sale->id,
                    'customer_id' => $sale->customer_id,
                    'reference' => 'PAY-LEGACY-'.$sale->id,
                    'method' => $method,
                    'source' => $method === 'credit' ? 'credit_settlement' : ($method === 'deposit' ? 'deposit_deduction' : 'pos_sale'),
                    'amount' => $sale->total,
                    'currency' => $sale->currency ?? 'NGN',
                    'status' => 'confirmed',
                    'client_request_id' => $sale->client_request_id,
                    'created_by' => $sale->user_id,
                    'confirmed_by' => $sale->user_id,
                    'confirmed_at' => $sale->created_at,
                    'created_at' => $sale->created_at,
                    'updated_at' => $sale->updated_at ?? now(),
                ]);

                $confirmed = collect([DB::table('payments')->find($paymentId)]);
            }

            foreach ($confirmed as $payment) {
                $source = $payment->source ?? ($payment->method === 'credit' ? 'credit_settlement' : ($payment->method === 'deposit' ? 'deposit_deduction' : 'pos_sale'));
                $method = $payment->method;
                $amount = (float) $payment->amount;

                // Expand legacy split blobs into one payment record per tender.
                $split = is_string($payment->split ?? null) ? json_decode($payment->split, true) : ($payment->split ?? []);
                if ($method === 'split' && is_array($split) && count($split) > 1) {
                    DB::table('payments')->where('id', $payment->id)->update(['status' => 'superseded']);
                    $confirmed = collect();
                    foreach (array_values($split) as $index => $part) {
                        $partMethod = (string) ($part['method'] ?? 'cash');
                        $partAmount = round((float) ($part['amount'] ?? 0), 2);
                        if ($partAmount <= 0) {
                            continue;
                        }
                        $newId = DB::table('payments')->insertGetId([
                            'business_id' => $sale->business_id,
                            'branch_id' => $sale->branch_id,
                            'sale_id' => $sale->id,
                            'customer_id' => $sale->customer_id,
                            'reference' => 'PAY-LEGACY-'.$sale->id.'-'.($index + 1),
                            'method' => $partMethod,
                            'source' => $partMethod === 'deposit' ? 'deposit_deduction' : 'pos_sale',
                            'amount' => $partAmount,
                            'currency' => $sale->currency ?? 'NGN',
                            'status' => 'confirmed',
                            'payment_group_id' => $payment->id,
                            'created_by' => $payment->created_by,
                            'confirmed_by' => $payment->confirmed_by ?? $sale->user_id,
                            'confirmed_at' => $payment->confirmed_at ?? $sale->created_at,
                            'created_at' => $payment->created_at ?? now(),
                            'updated_at' => now(),
                        ]);
                        $confirmed->push(DB::table('payments')->find($newId));
                    }
                    foreach ($confirmed as $tender) {
                        $this->ensureAllocationAndReceipt($sale, $tender);
                    }
                    continue;
                }

                DB::table('payments')->where('id', $payment->id)->update(['source' => $source]);
                $this->ensureAllocationAndReceipt($sale, DB::table('payments')->find($payment->id));
            }
        }
    }

    private function ensureAllocationAndReceipt(object $sale, object $payment): void
    {
        $exists = DB::table('payment_allocations')
            ->where('payment_id', $payment->id)
            ->where('sale_id', $sale->id)
            ->exists();

        if (! $exists) {
            DB::table('payment_allocations')->insert([
                'payment_id' => $payment->id,
                'sale_id' => $sale->id,
                'amount' => $payment->amount,
                'created_at' => $payment->created_at ?? now(),
                'updated_at' => now(),
            ]);
        }

        $hasReceipt = DB::table('sale_receipts')->where('payment_id', $payment->id)->exists();
        if ($hasReceipt) {
            return;
        }

        $items = DB::table('sale_items')->where('sale_id', $sale->id)->get()->map(fn ($item) => [
            'id' => (int) $item->id,
            'product_id' => $item->product_id === null ? null : (int) $item->product_id,
            'product_name' => $item->name,
            'sku' => $item->sku,
            'quantity' => (float) $item->quantity,
            'unit_price' => (float) $item->unit_price,
            'line_total' => (float) $item->line_total,
        ])->values()->all();

        DB::table('sale_receipts')->insert([
            'business_id' => $sale->business_id,
            'branch_id' => $sale->branch_id,
            'payment_id' => $payment->id,
            'sale_id' => $sale->id,
            'customer_id' => $sale->customer_id,
            'reference' => 'RCP-LEGACY-'.$payment->id,
            'receipt_date' => substr((string) ($payment->confirmed_at ?? $sale->created_at ?? now()), 0, 10),
            'amount' => $payment->amount,
            'method' => $payment->method,
            'currency' => $sale->currency ?? 'NGN',
            'status' => 'issued',
            'issued_by' => $payment->confirmed_by ?? $sale->user_id,
            'issued_at' => $payment->confirmed_at ?? $sale->created_at ?? now(),
            'snapshot' => json_encode([
                'sale_reference' => $sale->reference,
                'payment_reference' => $payment->reference,
                'items' => $items,
                'subtotal' => (float) $sale->subtotal,
                'discount_total' => (float) $sale->discount_total,
                'tax_total' => (float) $sale->tax_total,
                'total' => (float) $sale->total,
                'amount_paid' => $payment->amount,
                'items_total' => array_sum(array_column($items, 'line_total')),
            ]),
            'created_at' => $payment->created_at ?? now(),
            'updated_at' => now(),
        ]);
    }

    private function addUniqueIfMissing(string $table, array $columns, string $index): void
    {
        if (! $this->hasIndex($table, $index)) {
            Schema::table($table, fn (Blueprint $blueprint) => $blueprint->unique($columns, $index));
        }
    }

    private function addIndexIfMissing(string $table, string $column, string $index): void
    {
        if (! $this->hasIndex($table, $index)) {
            Schema::table($table, fn (Blueprint $blueprint) => $blueprint->index($column, $index));
        }
    }

    private function hasIndex(string $table, string $index): bool
    {
        return collect(Schema::getIndexes($table))->contains('name', $index);
    }
};
