import { http } from '../client'
import type { ApiEnvelope } from '../types'

export interface StaffEodSection {
  title: string
  kpis: Array<{ label: string; value: string | number }>
  columns: string[]
  rows: Array<Record<string, unknown>>
}

export interface StaffEodDocument {
  document_name: string
  reference: string
  business_name?: string | null
  business_address?: string | null
  business_phone?: string | null
  business_email?: string | null
  branch_name: string
  staff_name: string
  staff_position: string
  role_category: 'admin' | 'finance' | 'hr' | 'audit' | 'inventory' | 'manager' | 'rep' | 'other'
  report_date: string
  generated_at: string
  sections: StaffEodSection[]
  audit_hash: string
  note?: string | null
}

export const staffEodApi = {
  get: (params?: { user_id?: number; date?: string }) =>
    http.get<ApiEnvelope<StaffEodDocument>>('/staff/eod', { params }),

  staff: () => http.get<ApiEnvelope<Array<{ id: number; name: string; position?: string | null }>>>('/staff/eod/staff'),

  saveNote: (input: { user_id?: number; date: string; note?: string | null }) =>
    http.post<ApiEnvelope<{ note?: string | null; date: string }>>('/staff/eod/note', input),
}
