<?php
require __DIR__.'/vendor/autoload.php';
$app = require_once __DIR__.'/bootstrap/app.php';
$kernel = $app->make(Illuminate\Contracts\Http\Kernel::class);
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$admin = App\Models\User::create([
    'business_id' => 1, 'name' => 'Repro Admin', 'email' => 'repro.admin@demo.local',
    'password' => bcrypt('password'), 'is_active' => true,
]);
$admin->roles()->sync([2]);
$token = $admin->createToken('repro')->plainTextToken;

$payload = [
    'name' => 'Repro Staff', 'email' => 'repro.staff@demo.local',
    'password' => 'password123', 'phone' => '08011112222',
    'salary' => 150000, 'roles' => [], 'department_id' => null,
];

$request = Illuminate\Http\Request::create('/api/v1/staff', 'POST', $payload, [], [], [
    'HTTP_AUTHORIZATION' => 'Bearer '.$token,
    'HTTP_ACCEPT' => 'application/json',
    'HTTP_X_BUSINESS_ID' => '1',
    'HTTP_X_BRANCH_ID' => '1',
    'HTTP_X_CLIENT_REQUEST_ID' => 'repro-'.uniqid(),
]);
$response = $kernel->handle($request);
echo 'STATUS='.$response->getStatusCode().PHP_EOL;
echo $response->getContent().PHP_EOL;

// cleanup
App\Models\User::where('email', 'repro.staff@demo.local')->delete();
$admin->tokens()->delete();
$admin->delete();
