<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\Business;
use App\Models\Department;
use App\Models\User;
use App\Models\UserSession;
use App\Support\ApiResponse;
use App\Support\PermissionCatalog;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Storage;
use Spatie\Permission\Models\Role;

class StaffController extends Controller
{
    public function index(Request $request)
    {
        abort_unless($request->user()->can('staff.view'), 403);

        $perPage = $this->perPage($request);

        $query = User::query();
        \App\Support\TenantContext::scopeUsersToBranch($query);
        $paginator = $query
            ->where('business_id', TenantContext::businessId())
            // Platform operators are not part of the business workforce.
            ->whereDoesntHave('roles', fn ($q) => $q->where('name', 'Super Admin'))
            ->when(
                $request->filled('department_id'),
                fn ($q) => $q->where('department_id', (int) $request->query('department_id')),
            )
            ->when(
                $request->filled('role'),
                fn ($q) => $q->whereHas('roles', fn ($r) => $r->where('name', $request->query('role'))),
            )
            ->when(
                $request->filled('sex'),
                fn ($q) => $q->where('sex', $request->query('sex')),
            )
            ->with(['roles', 'department'])
            ->when($request->filled('search'), function ($query) use ($request) {
                $term = '%'.$request->string('search').'%';
                $query->where(fn ($q) => $q->where('name', 'like', $term)
                    ->orWhere('email', 'like', $term)
                    ->orWhere('phone', 'like', $term));
            })
            ->orderBy('name')
            ->paginate($perPage);

        return ApiResponse::paginator($paginator, map: fn (User $user) => $this->present($user));
    }

    /**
     * Workforce telemetry for the staff dashboard: headline KPIs (active staff,
     * till terminals, shift-attributed sales, drawer audit) plus a per-member
     * roster matrix with duty state, today's sales and effective permissions.
     */
    public function summary(Request $request)
    {
        $user = $request->user();
        abort_unless($user->can('staff.view') || $user->can('staff.edit'), 403);

        $businessId = TenantContext::businessId();
        $departmentId = $request->filled('department_id') ? (int) $request->query('department_id') : null;

        $members = User::query()
            ->where('business_id', $businessId)
            ->whereDoesntHave('roles', fn ($q) => $q->where('name', 'Super Admin'))
            ->when($departmentId !== null, fn ($q) => $q->where('department_id', $departmentId))
            ->with(['roles.permissions', 'permissions', 'department'])
            ->orderBy('name')
            ->get();

        $since = now()->subDay();
        $todayStart = now()->startOfDay();

        $openShifts = DB::table('shifts')
            ->where('business_id', $businessId)
            ->where('status', 'open')
            ->orderByDesc('id')
            ->get()
            ->unique('user_id')
            ->keyBy('user_id');

        $drawer = DB::table('shifts')
            ->where('business_id', $businessId)
            ->where('status', 'closed')
            ->where('closed_at', '>=', $since)
            ->selectRaw('COUNT(*) AS audits, COALESCE(SUM(variance), 0) AS variance, COALESCE(SUM(CASE WHEN variance = 0 THEN 1 ELSE 0 END), 0) AS exact')
            ->first();

        $todaySales = DB::table('sales')
            ->where('business_id', $businessId)
            ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
            ->where('created_at', '>=', $todayStart)
            ->groupBy('user_id')
            ->selectRaw('user_id, COALESCE(SUM(total), 0) AS value, COUNT(*) AS orders')
            ->get()
            ->keyBy('user_id');

        $branchNames = Branch::query()
            ->where('business_id', $businessId)
            ->pluck('name', 'id');

        $cards = [];
        $counts = ['on_duty' => 0, 'off_duty' => 0, 'cashiers' => 0, 'inventory' => 0, 'supervisors' => 0];
        $openTillBranches = [];

        foreach ($members as $member) {
            $shift = $openShifts->get($member->id);
            $onDuty = $shift !== null;
            $sale = $todaySales->get($member->id);

            $direct = $member->permissions->pluck('name');
            $viaRoles = $member->roles->flatMap(fn ($role) => $role->permissions->pluck('name'));
            $revoked = $member->revoked_permissions ?? [];
            $effective = $direct->merge($viaRoles)
                ->unique()
                ->reject(fn (string $permission) => in_array($permission, $revoked, true))
                ->values()
                ->all();

            $isCashier = in_array('shifts.operate', $effective, true) || in_array('sales.create', $effective, true);
            $isInventory = array_filter($effective, fn (string $p) => str_starts_with($p, 'inventory.')) !== [];
            $isSupervisor = in_array('staff.permissions', $effective, true) || in_array('staff.edit', $effective, true);

            if ($onDuty) {
                $counts['on_duty']++;
                $openTillBranches[(int) $shift->branch_id] = true;
            } else {
                $counts['off_duty']++;
            }
            if ($isCashier) {
                $counts['cashiers']++;
            }
            if ($isInventory) {
                $counts['inventory']++;
            }
            if ($isSupervisor) {
                $counts['supervisors']++;
            }

            $roleNames = $member->getRoleNames()->values()->all();
            $branchIds = $member->branch_ids ?? [];

            $cards[] = [
                'id' => $member->id,
                'user_id' => $member->id,
                'name' => $member->name,
                'email' => $member->email,
                'phone' => $member->phone,
                'avatar_url' => $member->avatar_url,
                'employee_code' => 'EMP-'.str_pad((string) $member->id, 3, '0', STR_PAD_LEFT),
                'roles' => $roleNames,
                'tier' => $this->tier($roleNames),
                'branch_ids' => $branchIds,
                'branch_names' => collect($branchIds)
                    ->map(fn ($id) => $branchNames[$id] ?? '#'.$id)
                    ->values()
                    ->all(),
                'department_id' => $member->department_id,
                'department' => $member->department?->name,
                'salary' => (float) $member->salary,
                'is_active' => (bool) $member->is_active,
                'last_active_at' => $member->last_login_at?->toIso8601String(),
                'on_duty' => $onDuty,
                'is_cashier' => $isCashier,
                'is_inventory_lead' => $isInventory,
                'is_supervisor' => $isSupervisor,
                'shift' => $shift ? [
                    'id' => (int) $shift->id,
                    'branch_id' => (int) $shift->branch_id,
                    'branch_name' => $branchNames[$shift->branch_id] ?? null,
                    'opened_at' => $shift->opened_at ? Carbon::parse($shift->opened_at)->toIso8601String() : null,
                    'opening_cash' => (float) $shift->opening_cash,
                    'expected_cash' => (float) $shift->expected_cash,
                ] : null,
                'sales_today' => (float) ($sale->value ?? 0),
                'orders_today' => (int) ($sale->orders ?? 0),
                'permissions_count' => count($effective),
                'can' => [
                    'credit' => in_array('sales.credit', $effective, true),
                    'discount' => in_array('sales.discount', $effective, true),
                    'refund' => in_array('sales.refund', $effective, true),
                    'reconcile' => in_array('shifts.reconcile', $effective, true),
                    'approve' => array_intersect($effective, [
                        'finance.payment_approve', 'expenses.approve', 'purchases.approve', 'inventory.approve',
                    ]) !== [],
                ],
            ];
        }

        $gmvValue = (float) $todaySales->sum('value');
        $gmvOrders = (int) $todaySales->sum('orders');
        $audits = (int) ($drawer->audits ?? 0);
        $exact = (int) ($drawer->exact ?? 0);

        return ApiResponse::success([
            'business_id' => $businessId,
            'currency' => Business::query()->whereKey($businessId)->value('currency') ?? 'NGN',
            'staff' => [
                'total' => $members->count(),
                'active' => $members->where('is_active', true)->count(),
                'on_duty' => $counts['on_duty'],
                'off_duty' => $counts['off_duty'],
            ],
            'tills' => [
                'open' => $openShifts->count(),
                'branches' => count($openTillBranches),
            ],
            'shift_gmv' => [
                'value' => round($gmvValue, 2),
                'orders' => $gmvOrders,
                'average' => $gmvOrders > 0 ? round($gmvValue / $gmvOrders, 2) : 0.0,
            ],
            'drawer' => [
                'accuracy_pct' => $audits > 0 ? round(($exact / $audits) * 100, 1) : 100.0,
                'variance' => round((float) ($drawer->variance ?? 0), 2),
                'audits' => $audits,
            ],
            'filters' => [
                'all' => $members->count(),
                'on_duty' => $counts['on_duty'],
                'cashiers' => $counts['cashiers'],
                'inventory' => $counts['inventory'],
                'supervisors' => $counts['supervisors'],
                'off_duty' => $counts['off_duty'],
            ],
            'members' => $cards,
        ]);
    }

    public function toggle(Request $request, int $staff)
    {
        abort_unless($request->user()->can('staff.edit'), 403);
        $user = User::query()->findOrFail($staff);
        $user->forceFill(['is_active' => ! $user->is_active])->save();
        AuditLog::record('staff.toggled', 'user', (int) $user->id, ['is_active' => (bool) $user->is_active]);

        return ApiResponse::success($this->present($user->fresh()->load('department')), $user->is_active ? 'Staff enabled.' : 'Staff disabled.');
    }

    public function changeDepartment(Request $request, int $staff)
    {
        abort_unless($request->user()->can('staff.edit'), 403);
        $data = $request->validate(['department_id' => ['nullable', 'integer', 'exists:departments,id']]);
        $user = User::query()->findOrFail($staff);
        $user->forceFill(['department_id' => $data['department_id'] ?? null])->save();
        AuditLog::record('staff.department_changed', 'user', (int) $user->id, ['department_id' => $user->department_id]);

        return ApiResponse::success($this->present($user->fresh()->load('department')), 'Department updated.');
    }

    public function show(Request $request, int $staff)
    {
        abort_unless($request->user()->can('staff.view'), 403);

        return ApiResponse::success($this->present($this->find($staff)));
    }

    public function store(Request $request, \App\Services\AllocationService $allocations)
    {
        abort_unless($request->user()->can('staff.create'), 403);

        $businessId = (int) TenantContext::businessId();

        $staffLimit = \App\Models\Subscription::withoutGlobalScope('tenant-business')
            ->where('business_id', $businessId)
            ->latest('id')
            ->first()?->limit('staff_limit');

        if ($staffLimit !== null) {
            $existingStaff = User::withoutGlobalScope('tenant-business')
                ->where('business_id', $businessId)
                ->count();

            if ($existingStaff >= $staffLimit) {
                throw new ApiException(
                    'STAFF_LIMIT',
                    sprintf('Your plan allows at most %d staff account(s). Upgrade to add more.', $staffLimit),
                    422,
                );
            }
        }

        $data = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'email' => ['required', 'email', 'max:191', 'unique:users,email'],
            'password' => ['nullable', 'string', 'min:8'],
            'phone' => ['nullable', 'string', 'max:30'],
            'sex' => ['nullable', 'in:male,female,other'],
            'nin' => ['nullable', 'string', 'max:60'],
            'dob' => ['nullable', 'date'],
            'address' => ['nullable', 'string', 'max:1000'],
            'marital_status' => ['nullable', 'in:single,married,divorced,widowed,other'],
            'guarantor_name' => ['nullable', 'string', 'max:150'],
            'guarantor_phone' => ['nullable', 'string', 'max:30'],
            'guarantor_address' => ['nullable', 'string', 'max:500'],
            'salary' => ['required', 'numeric', 'min:0'],
            'image' => ['nullable', 'image', 'max:4096'],
            'roles' => ['nullable', 'array'],
            'roles.*' => ['string'],
            'branch_ids' => ['nullable', 'array'],
            'branch_ids.*' => ['integer'],
            'department_id' => ['nullable', 'integer'],
        ]);

        $roles = $this->allowedRoles($data['roles'] ?? []);
        $this->assertDepartmentForSalesRep($roles, $data['department_id'] ?? null);

        $user = User::create([
            'business_id' => $businessId,
            'name' => $data['name'],
            'email' => $data['email'],
            'phone' => $data['phone'] ?? null,
            'sex' => $data['sex'] ?? null,
            'nin' => $data['nin'] ?? null,
            'dob' => $data['dob'] ?? null,
            'address' => $data['address'] ?? null,
            'marital_status' => $data['marital_status'] ?? null,
            'guarantor_name' => $data['guarantor_name'] ?? null,
            'guarantor_phone' => $data['guarantor_phone'] ?? null,
            'guarantor_address' => $data['guarantor_address'] ?? null,
            'salary' => (float) $data['salary'],
            'avatar_url' => $this->storeAvatar($request),
            'department_id' => $this->resolveDepartment($data['department_id'] ?? null),
            'password' => $data['password'] ?? Str::password(12),
            'branch_ids' => $data['branch_ids'] ?? [],
            'is_active' => true,
        ]);

        if ($roles !== []) {
            $user->syncRoles($roles);
        }

        $allocations->attachUser($businessId, $user->id);

        AuditLog::record('staff.created', 'user', $user->id, $user->only(['name', 'email']));

        return ApiResponse::success($this->present($user->fresh(['roles', 'department'])), 'Staff member created.');
    }

    public function update(Request $request, int $staff)
    {
        abort_unless($request->user()->can('staff.edit'), 403);

        $user = $this->find($staff);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:150'],
            'email' => ['sometimes', 'email', 'max:191', 'unique:users,email,'.$user->id],
            'password' => ['nullable', 'string', 'min:8'],
            'phone' => ['nullable', 'string', 'max:30'],
            'sex' => ['nullable', 'in:male,female,other'],
            'nin' => ['nullable', 'string', 'max:60'],
            'dob' => ['nullable', 'date'],
            'address' => ['nullable', 'string', 'max:1000'],
            'marital_status' => ['nullable', 'in:single,married,divorced,widowed,other'],
            'guarantor_name' => ['nullable', 'string', 'max:150'],
            'guarantor_phone' => ['nullable', 'string', 'max:30'],
            'guarantor_address' => ['nullable', 'string', 'max:500'],
            'salary' => ['sometimes', 'numeric', 'min:0'],
            'image' => ['nullable', 'image', 'max:4096'],
            'roles' => ['nullable', 'array'],
            'roles.*' => ['string'],
            'branch_ids' => ['nullable', 'array'],
            'branch_ids.*' => ['integer'],
            'department_id' => ['nullable', 'integer'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        if (array_key_exists('is_active', $data) && $data['is_active'] === false && $user->id === $request->user()->id) {
            throw new ApiException('CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own account.', 422);
        }

        $avatar = $this->storeAvatar($request);

        $user->fill(array_filter([
            'name' => $data['name'] ?? null,
            'email' => $data['email'] ?? null,
            'phone' => $data['phone'] ?? null,
            'sex' => $data['sex'] ?? null,
            'nin' => $data['nin'] ?? null,
            'dob' => $data['dob'] ?? null,
            'address' => $data['address'] ?? null,
            'marital_status' => $data['marital_status'] ?? null,
            'guarantor_name' => $data['guarantor_name'] ?? null,
            'guarantor_phone' => $data['guarantor_phone'] ?? null,
            'guarantor_address' => $data['guarantor_address'] ?? null,
            'salary' => $data['salary'] ?? null,
            'avatar_url' => $avatar,
        ], fn ($value) => $value !== null));

        $roles = array_key_exists('roles', $data) && $data['roles'] !== null
            ? $this->allowedRoles($data['roles'])
            : $user->getRoleNames()->values()->all();
        $departmentId = array_key_exists('department_id', $data)
            ? $this->resolveDepartment($data['department_id'])
            : $user->department_id;
        $this->assertDepartmentForSalesRep($roles, $departmentId);

        if (array_key_exists('branch_ids', $data)) {
            $user->branch_ids = $data['branch_ids'] ?? [];
        }
        if (array_key_exists('department_id', $data)) {
            $user->department_id = $departmentId;
        }
        if (array_key_exists('is_active', $data)) {
            $user->is_active = $data['is_active'];
        }
        if (! empty($data['password'])) {
            $user->password = $data['password'];
        }

        $user->save();

        if (array_key_exists('roles', $data) && $data['roles'] !== null) {
            $user->syncRoles($roles);
        }

        AuditLog::record('staff.updated', 'user', $user->id, $user->only(['name', 'email']));

        return ApiResponse::success($this->present($user->fresh(['roles', 'department'])), 'Staff member updated.');
    }

    public function roles(Request $request)
    {
        abort_unless($request->user()->can('staff.view') || $request->user()->can('staff.permissions'), 403);

        $businessId = TenantContext::businessId();

        $roles = Role::query()
            ->where(fn ($q) => $q->whereNull('business_id')->orWhere('business_id', $businessId))
            ->with('permissions')
            ->orderBy('name')
            ->get();

        return ApiResponse::success($roles->map(fn (Role $role) => $this->presentRole($role))->values()->all());
    }

    public function createRole(Request $request)
    {
        abort_unless($request->user()->can('staff.permissions'), 403);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'description' => ['nullable', 'string', 'max:255'],
            'permissions' => ['array'],
            'permissions.*' => ['string'],
        ]);

        if (Role::query()->where('name', $data['name'])->where('guard_name', 'web')->exists()) {
            throw new ApiException('ROLE_EXISTS', 'A role with this name already exists.', 422, [
                'name' => ['A role with this name already exists.'],
            ]);
        }

        $role = Role::create(['name' => $data['name'], 'guard_name' => 'web']);
        $role->forceFill(['business_id' => TenantContext::businessId()])->save();

        $permissions = array_values(array_intersect($data['permissions'] ?? [], PermissionCatalog::all()));
        $role->syncPermissions($permissions);

        AuditLog::record('role.created', 'role', $role->id, ['name' => $role->name]);

        return ApiResponse::success($this->presentRole($role->load('permissions')), 'Role created.');
    }

    public function permissions(Request $request)
    {
        abort_unless($request->user()->can('staff.view') || $request->user()->can('staff.permissions'), 403);

        return ApiResponse::success(PermissionCatalog::catalog());
    }

    public function staffPermissions(Request $request, int $staff)
    {
        abort_unless($request->user()->can('staff.permissions'), 403);

        $user = $this->find($staff);

        return ApiResponse::success([
            'user_id' => $user->id,
            'name' => $user->name,
            'roles' => $user->getRoleNames()->values()->all(),
            'permissions' => $user->getDirectPermissions()->pluck('name')->values()->all(),
            'effective_permissions' => $user->getAllPermissions()->pluck('name')->values()->all(),
            'catalog' => PermissionCatalog::catalog(),
        ]);
    }

    public function syncPermissions(Request $request, int $staff)
    {
        abort_unless($request->user()->can('staff.permissions'), 403);

        $user = $this->find($staff);

        if ($user->id === $request->user()->id) {
            throw new ApiException('CANNOT_EDIT_OWN_PERMISSIONS', 'You cannot change your own permissions.', 422);
        }

        $data = $request->validate([
            'permissions' => ['present', 'array'],
            'permissions.*' => ['string'],
        ]);

        $desired = array_values(array_intersect($data['permissions'], PermissionCatalog::all()));

        if (! $request->user()->isSuperAdmin()) {
            $actorPermissions = $request->user()->getAllPermissions()->pluck('name')->all();
            $desired = array_values(array_intersect($desired, $actorPermissions));
        }

        $rolePermissions = $user->getPermissionsViaRoles()->pluck('name')->unique()->values()->all();
        $direct = array_values(array_diff($desired, $rolePermissions));
        $revoked = array_values(array_diff($rolePermissions, $desired));

        $user->syncPermissions($direct);
        $user->forceFill(['revoked_permissions' => $revoked !== [] ? $revoked : null])->save();
        $user->unsetRelation('permissions')->unsetRelation('roles');

        AuditLog::record('staff.permissions_synced', 'user', $user->id, [
            'granted' => $direct,
            'revoked' => $revoked,
        ]);

        return ApiResponse::success([
            'user_id' => $user->id,
            'permissions' => $user->getDirectPermissions()->pluck('name')->values()->all(),
            'revoked_permissions' => $user->revoked_permissions ?? [],
            'effective_permissions' => $user->getAllPermissions()->pluck('name')->values()->all(),
        ], 'Permissions updated.');
    }

    public function activity(Request $request)
    {
        abort_unless($request->user()->can('staff.view') || $request->user()->can('audit.view'), 403);

        $perPage = $this->perPage($request);

        $query = AuditLog::query();
        \App\Support\TenantContext::scopeToBranch($query);
        $paginator = $query
            ->where('business_id', TenantContext::businessId())
            ->when($request->filled('user_id'), fn ($q) => $q->where('user_id', (int) $request->query('user_id')))
            ->with('user:id,name')
            ->orderByDesc('id')
            ->paginate($perPage);

        return ApiResponse::paginator($paginator, map: fn (AuditLog $log) => [
            'id' => $log->id,
            'user_id' => $log->user_id,
            'user_name' => $log->user?->name ?? 'System',
            'action' => $log->action,
            'description' => trim(($log->entity_type ?? '').($log->entity_id ? ' #'.$log->entity_id : '')),
            'ip' => $log->ip_address,
            'created_at' => $log->created_at?->toIso8601String(),
        ]);
    }

    public function sessions(Request $request)
    {
        $sessions = UserSession::query()
            ->where('user_id', $request->user()->id)
            ->orderByDesc('is_current')
            ->orderByDesc('last_active_at')
            ->get();

        return ApiResponse::success($sessions->map(fn (UserSession $session) => [
            'id' => $session->id,
            'device' => $session->device ?? 'Unknown device',
            'ip' => $session->ip,
            'is_current' => $session->is_current,
            'last_active_at' => $session->last_active_at?->toIso8601String(),
        ])->values()->all());
    }

    public function revokeSession(Request $request, int $session)
    {
        $record = UserSession::query()
            ->where('user_id', $request->user()->id)
            ->findOrFail($session);

        if ($record->is_current) {
            throw new ApiException('CANNOT_REVOKE_CURRENT', 'You cannot revoke your current session.', 422);
        }

        if ($record->personal_access_token_id !== null) {
            $request->user()->tokens()->whereKey($record->personal_access_token_id)->delete();
        }

        $record->delete();

        return ApiResponse::success(null, 'Session revoked.');
    }

    private function find(int $id): User
    {
        return User::query()
            ->where('business_id', TenantContext::businessId())
            ->with('department')
            ->findOrFail($id);
    }

    private function resolveDepartment(mixed $id): ?int
    {
        if ($id === null || $id === '') {
            return null;
        }

        $department = Department::query()->find((int) $id);

        if ($department === null) {
            throw new ApiException('DEPARTMENT_INVALID', 'The selected department does not exist.', 422, [
                'department_id' => ['The selected department does not exist.'],
            ]);
        }

        return (int) $department->id;
    }

    /**
     * Sales representatives work against department-scoped stock, so they must
     * always have a department. Other roles may remain unassigned.
     *
     * @param  array<int, string>  $roles
     */
    private function assertDepartmentForSalesRep(array $roles, mixed $departmentId): void
    {
        if (! in_array('Sales Representative', $roles, true)) {
            return;
        }

        if ($departmentId === null || $departmentId === '') {
            throw new ApiException('DEPARTMENT_REQUIRED', 'Sales representatives must be assigned to a department.', 422, [
                'department_id' => ['Sales representatives must be assigned to a department.'],
            ]);
        }
    }

    private function present(User $user): array
    {
        return [
            'id' => $user->id,
            'user_id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'phone' => $user->phone,
            'sex' => $user->sex,
            'nin' => $user->nin,
            'dob' => $user->dob?->toDateString(),
            'address' => $user->address,
            'marital_status' => $user->marital_status,
            'guarantor_name' => $user->guarantor_name,
            'guarantor_phone' => $user->guarantor_phone,
            'guarantor_address' => $user->guarantor_address,
            'avatar_url' => $user->avatar_url,
            'roles' => $user->getRoleNames()->values()->all(),
            'branch_ids' => $user->branch_ids ?? [],
            'department_id' => $user->department_id,
            'department' => $user->relationLoaded('department') ? $user->department?->name : null,
            'salary' => (float) $user->salary,
            'is_active' => (bool) $user->is_active,
            'last_active_at' => $user->last_login_at?->toIso8601String(),
        ];
    }

    /**
     * @param  array<int, string>  $roles
     */
    private function tier(array $roles): string
    {
        if (in_array('Super Admin', $roles, true)) {
            return 'Command';
        }
        if (in_array('Store Manager', $roles, true) || in_array('Supervisor', $roles, true)) {
            return 'Supervisor';
        }
        if (in_array('Finance Officer', $roles, true)) {
            return 'Finance';
        }
        if (in_array('Inventory Officer', $roles, true)) {
            return 'Inventory';
        }
        if (in_array('Sales Representative', $roles, true)) {
            return 'Till';
        }
        if (in_array('Auditor', $roles, true)) {
            return 'Audit';
        }

        return 'Unassigned';
    }

    private function presentRole(Role $role): array
    {
        return [
            'id' => $role->id,
            'name' => $role->name,
            'description' => null,
            'is_custom' => $role->business_id !== null,
            'permissions' => $role->permissions->pluck('name')->values()->all(),
        ];
    }

    /**
     * @param  array<int, string>  $names
     * @return array<int, string>
     */
    private function storeAvatar(Request $request): ?string
    {
        if (! $request->hasFile('image')) {
            return null;
        }

        return '/storage/'.$request->file('image')->store('staff', 'public');
    }

    private function allowedRoles(array $names): array
    {
        $businessId = TenantContext::businessId();
        $actor = auth()->user();

        $names = array_values(array_filter(
            $names,
            fn (string $name) => $name !== 'Super Admin' || ($actor !== null && $actor->hasRole('Super Admin')),
        ));

        return Role::query()
            ->whereIn('name', $names)
            ->where(fn ($q) => $q->whereNull('business_id')->orWhere('business_id', $businessId))
            ->pluck('name')
            ->values()
            ->all();
    }

    private function perPage(Request $request): int
    {
        return min(max((int) $request->query('per_page', 20), 1), 100);
    }
}