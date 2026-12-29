<?php
require __DIR__.'/vendor/autoload.php';
$app = require_once __DIR__.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
echo "== deposits ==\n";
foreach (Illuminate\Support\Facades\DB::select('SELECT id,business_id,customer_id,opened_session_id,reference,amount,available_balance,total_deducted,total_refunded,status FROM customer_deposits ORDER BY id') as $r) echo json_encode($r)."\n";
echo "== deposit ledger ==\n";
foreach (Illuminate\Support\Facades\DB::select('SELECT id,customer_deposit_id,customer_id,customer_session_id,type,amount,balance_after,reference,description FROM customer_deposit_ledger_entries ORDER BY id') as $r) echo json_encode($r)."\n";
echo "== sessions ==\n";
foreach (Illuminate\Support\Facades\DB::select('SELECT id,business_id,customer_id,reference,status FROM customer_sessions ORDER BY id') as $r) echo json_encode($r)."\n";
