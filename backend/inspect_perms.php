<?php
require __DIR__.'/vendor/autoload.php';
$app = require_once __DIR__.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
foreach (App\Models\User::whereIn('email', ['admin@demo.local', 'owner@demo.local', 'cashier@demo.local'])->get() as $u) {
    echo $u->email.' ('.implode(',', $u->getRoleNames()->all()).') -> '.($u->can('customer_deposit.view') ? 'YES' : 'NO').PHP_EOL;
}
