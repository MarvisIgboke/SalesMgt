<?php

use App\Support\PermissionCatalog;
use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;

return new class extends Migration
{
    public function up(): void
    {
        app()[\Spatie\Permission\PermissionRegistrar::class]->forgetCachedPermissions();

        $role = Role::findOrCreate('Supervisor', 'web');
        $keys = PermissionCatalog::supervisor();
        $ids = Permission::query()
            ->where('guard_name', 'web')
            ->whereIn('name', $keys)
            ->pluck('id')
            ->all();

        $role->syncPermissions($ids);
    }

    public function down(): void
    {
        Role::query()->where('name', 'Supervisor')->where('guard_name', 'web')->delete();
    }
};
