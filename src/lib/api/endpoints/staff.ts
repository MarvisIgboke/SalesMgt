import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface StaffMember {
  id: number
  user_id: number
  name: string
  email: string
  phone?: string | null
  sex?: string | null
  nin?: string | null
  dob?: string | null
  address?: string | null
  marital_status?: string | null
  guarantor_name?: string | null
  guarantor_phone?: string | null
  guarantor_address?: string | null
  avatar_url?: string | null
  roles: string[]
  branch_ids: number[]
  department_id?: number | null
  department?: string | null
  salary: number
  is_active: boolean
  last_active_at?: string | null
}

export interface StaffDashboard {
  filters?: { from: string; to: string }
  active_shift_sales?: number
  stats: {
    total_staff: number
    active_staff: number
    on_duty: number
    total_departments: number
  }
  department_mix: Array<{ label: string; value: number }>
  sales_by_staff: Array<{ label: string; value: number }>
  sales_trend: Array<{ month: string; value: number; orders: number }>
  performance: Array<{
    id: number
    name: string
    roles: string[]
    department: string
    is_active: boolean
    on_duty: boolean
    sales: number
    orders: number
    shifts: number
  }>
  department_performance: Array<{
    id: number
    name: string
    is_active: boolean
    staff_count: number
    product_count: number
    items_sold: number
    sales: number
  }>
}

export interface StaffDocument {
  id: number
  staff_id: number
  title: string
  path: string
  url?: string
  original_name?: string | null
  mime?: string | null
  size?: number | null
  staff_name?: string | null
  created_at?: string | null
}

export interface StaffDocumentsSummary {
  total_documents: number
  total_staff_with_documents: number
  total_images: number
  total_other_documents: number
}

export interface EngagementDocument {
  id: number
  path: string
  url?: string
  original_name: string
  mime: string | null
  size: number
  uploaded_by_name?: string | null
  created_at?: string | null
}

export interface StaffEngagementItem {
  id: number
  documents?: EngagementDocument[]
  staff_id?: number
  staff_name?: string | null
  title?: string | null
  body?: string | null
  message?: string | null
  description?: string | null
  report?: string | null
  review_notes?: string | null
  status?: string
  type?: string
  response?: string | null
  due_date?: string | null
  submitted_at?: string | null
  reviewed_at?: string | null
  responded_at?: string | null
  read_at?: string | null
  created_at?: string | null
  evidences?: Array<{ id: number; path: string; url?: string; original_name?: string | null }>
  audience?: string
  branch_name?: string | null
  department_name?: string | null
  published_at?: string | null
  staff_count?: number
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
  sex?: string
  nin?: string
  dob?: string
  address?: string
  marital_status?: string
  guarantor_name?: string
  guarantor_phone?: string
  guarantor_address?: string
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

function toEngagementBody(input: Record<string, unknown>): unknown {
  const { documents, ...fields } = input
  if (! Array.isArray(documents) || documents.length === 0) return fields
  const form = new FormData()
  Object.entries(fields).forEach(([key, value]) => {
    if (value !== undefined && value !== null) form.append(key, String(value))
  })
  documents.forEach((file) => form.append('documents[]', file as File))
  return form
}

export const staffApi = {
  list: (params?: {
    page?: number
    per_page?: number
    search?: string
    role?: string
    department_id?: number
    sex?: string
  }) => http.get<Paginated<StaffMember>>('/staff', { params }),

  dashboard: (params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<StaffDashboard>>('/staff/dashboard', { params }),

  toggle: (id: number) => http.post<ApiEnvelope<StaffMember>>(`/staff/${id}/toggle`),

  changeDepartment: (id: number, department_id: number | null) =>
    http.put<ApiEnvelope<StaffMember>>(`/staff/${id}/department`, { department_id }),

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

  activity: (params?: { user_id?: number; page?: number; per_page?: number }) =>
    http.get<Paginated<ActivityLog>>('/staff/activity', { params }),

  sessions: () => http.get<ApiEnvelope<UserSession[]>>('/staff/sessions'),

  revokeSession: (id: number) => http.delete<ApiEnvelope<null>>(`/staff/sessions/${id}`),

  announcements: (params?: { audience?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<ApiEnvelope<StaffEngagementItem[]>>('/staff/engagement/announcements', { params }),

  announcementsSummary: (params?: { audience?: string; from?: string; to?: string }) =>
    http.get<ApiEnvelope<{
      total_announcements: number
      total_all_staff: number
      total_targeted: number
      total_documents: number
    }>>('/staff/engagement/announcements/summary', { params }),
  createAnnouncement: (input: { title: string; body: string; audience: string; branch_id?: number; department_id?: number; documents?: File[] }) =>
    http.post<ApiEnvelope<StaffEngagementItem>>('/staff/engagement/announcements', toEngagementBody(input)),

  queries: (params?: { user_id?: number; status?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<ApiEnvelope<StaffEngagementItem[]>>('/staff/engagement/queries', { params }),
  createQuery: (input: { staff_id: number; title: string; message: string; documents?: File[] }) =>
    http.post<ApiEnvelope<StaffEngagementItem>>('/staff/engagement/queries', toEngagementBody(input)),
  respondQuery: (id: number, response: string) =>
    http.post<ApiEnvelope<StaffEngagementItem>>(`/staff/engagement/queries/${id}/respond`, { response }),

  tasks: (params?: { user_id?: number; status?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<ApiEnvelope<StaffEngagementItem[]>>('/staff/engagement/tasks', { params }),
  createTask: (input: { staff_id: number; title: string; description?: string; due_date?: string; documents?: File[] }) =>
    http.post<ApiEnvelope<StaffEngagementItem>>('/staff/engagement/tasks', toEngagementBody(input)),
  submitTask: (id: number, report: string, files: File[]) => {
    const form = new FormData()
    form.append('report', report)
    files.forEach((file) => form.append('documents[]', file))
    return http.post<ApiEnvelope<StaffEngagementItem>>(`/staff/engagement/tasks/${id}/submit`, form)
  },
  reviewTask: (id: number, decision: 'completed' | 'returned' | 'cancelled', notes?: string) =>
    http.post<ApiEnvelope<StaffEngagementItem>>(`/staff/engagement/tasks/${id}/review`, { decision, notes }),

  comments: (params?: { user_id?: number; status?: string; type?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<ApiEnvelope<StaffEngagementItem[]>>('/staff/engagement/comments', { params }),
  createComment: (input: { type: string; title?: string; body: string; documents?: File[] }) =>
    http.post<ApiEnvelope<StaffEngagementItem>>('/staff/engagement/comments', toEngagementBody(input)),
  respondComment: (id: number, response: string) =>
    http.post<ApiEnvelope<StaffEngagementItem>>(`/staff/engagement/comments/${id}/respond`, { response }),
  markCommentRead: (id: number) =>
    http.post<ApiEnvelope<StaffEngagementItem>>(`/staff/engagement/comments/${id}/read`, {}),

  documents: (staffId: number) =>
    http.get<ApiEnvelope<StaffDocument[]>>(`/staff/${staffId}/documents`),
  allDocuments: (params?: { user_id?: number; from?: string; to?: string; search?: string }) =>
    http.get<ApiEnvelope<StaffDocument[]>>('/staff/documents/all', { params }),
  documentsSummary: (params?: { user_id?: number; from?: string; to?: string; search?: string }) =>
    http.get<ApiEnvelope<StaffDocumentsSummary>>('/staff/documents/summary', { params }),
  uploadDocument: (staffId: number, title: string, file: File) => {
    const form = new FormData()
    form.append('title', title)
    form.append('file', file)
    return http.post<ApiEnvelope<StaffDocument>>(`/staff/${staffId}/documents`, form)
  },
  removeDocument: (id: number) => http.delete<ApiEnvelope<null>>(`/staff/documents/${id}`),
}