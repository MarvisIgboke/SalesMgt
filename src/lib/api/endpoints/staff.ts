import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface StaffMember {
  id: number
  user_id: number
  name: string
  email: string
  phone?: string | null
  avatar_url?: string | null
  roles: string[]
  branch_ids: number[]
  department_id?: number | null
  department?: string | null
  salary: number
  is_active: boolean
  last_active_at?: string | null
}

export interface Role {
  id: number
  name: string
  description?: string | null
  is_custom: boolean
  permissions: string[]
}

export interface StaffInput {
  name: string
  email: string
  password?: string
  phone?: string
  salary: number
  roles?: string[]
  branch_ids?: number[]
  department_id?: number | null
  is_active?: boolean
  image?: File | null
}

export interface StaffCapabilities {
  credit: boolean
  discount: boolean
  refund: boolean
  reconcile: boolean
  approve: boolean
}

export interface StaffShiftInfo {
  id: number
  branch_id: number
  branch_name: string | null
  opened_at: string | null
  opening_cash: number
  expected_cash: number
}

export interface StaffSummaryMember extends StaffMember {
  employee_code: string
  tier: string
  branch_names: string[]
  on_duty: boolean
  is_cashier: boolean
  is_inventory_lead: boolean
  is_supervisor: boolean
  shift: StaffShiftInfo | null
  sales_today: number
  orders_today: number
  permissions_count: number
  can: StaffCapabilities
}

export interface StaffSummary {
  business_id: number
  currency: string
  staff: {
    total: number
    active: number
    on_duty: number
    off_duty: number
  }
  tills: {
    open: number
    branches: number
  }
  shift_gmv: {
    value: number
    orders: number
    average: number
  }
  drawer: {
    accuracy_pct: number
    variance: number
    audits: number
  }
  filters: {
    all: number
    on_duty: number
    cashiers: number
    inventory: number
    supervisors: number
    off_duty: number
  }
  members: StaffSummaryMember[]
}

export interface ActivityLog {
  id: number
  user_id: number
  user_name: string
  action: string
  description?: string
  ip?: string
  created_at: string
}

export interface UserSession {
  id: number
  device: string
  ip?: string
  is_current: boolean
  last_active_at: string
}

export interface PermissionItem {
  key: string
  label: string
  group: string
}

export interface StaffPermissionDetail {
  user_id: number
  name: string
  roles: string[]
  permissions: string[]
  effective_permissions: string[]
  catalog: PermissionItem[]
}

export interface SyncPermissionsResult {
  user_id: number
  permissions: string[]
  revoked_permissions?: string[]
  effective_permissions: string[]
}

export const staffApi = {
  list: (params?: { page?: number; per_page?: number; search?: string }) =>
    http.get<Paginated<StaffMember>>('/staff', { params }),

  summary: (params?: { department_id?: number }) =>
    http.get<ApiEnvelope<StaffSummary>>('/staff/summary', { params }),

  get: (id: number) => http.get<ApiEnvelope<StaffMember>>(`/staff/${id}`),

  create: (input: StaffInput | FormData) => http.post<ApiEnvelope<StaffMember>>('/staff', input),

  update: (id: number, input: Partial<StaffInput> | FormData) => {
    if (input instanceof FormData) {
      input.append('_method', 'PUT')
      return http.post<ApiEnvelope<StaffMember>>(`/staff/${id}`, input)
    }
    return http.put<ApiEnvelope<StaffMember>>(`/staff/${id}`, input)
  },

  roles: () => http.get<ApiEnvelope<Role[]>>('/staff/roles'),

  permissions: () =>
    http.get<ApiEnvelope<Array<{ key: string; label: string; group: string }>>>('/staff/permissions'),

  staffPermissions: (id: number) =>
    http.get<ApiEnvelope<StaffPermissionDetail>>(`/staff/${id}/permissions`),

  syncPermissions: (id: number, permissions: string[]) =>
    http.put<ApiEnvelope<SyncPermissionsResult>>(`/staff/${id}/permissions`, { permissions }),

  createRole: (input: { name: string; description?: string; permissions: string[] }) =>
    http.post<ApiEnvelope<Role>>('/staff/roles', input),

  activity: (params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<ActivityLog>>('/staff/activity', { params }),

  sessions: () => http.get<ApiEnvelope<UserSession[]>>('/staff/sessions'),

  revokeSession: (id: number) => http.delete<ApiEnvelope<null>>(`/staff/sessions/${id}`),
}