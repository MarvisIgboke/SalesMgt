import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface ReportDefinition {
  key: string
  label: string
  group: string
  builder: string
  dataset: string | null
  unit_scoped: boolean
  permission: string
}

export interface ReportKpi {
  label: string
  value: string | number
}

export interface ReportSection {
  title: string
  kpis: ReportKpi[]
  columns: string[]
  rows: Array<Record<string, unknown>>
}

export interface ReportDocument {
  report_name: string
  business_name?: string | null
  business_address?: string | null
  business_email?: string | null
  business_phone?: string | null
  branch_name: string
  user_name?: string | null
  user_position?: string | null
  report_date: string
  period_from: string
  period_to: string
  sections: ReportSection[]
  raw?: Record<string, unknown>
}

export interface ReportSubmission {
  id: number
  report_run_id: number
  recipient_id: number
  recipient_name?: string | null
  recipient_position?: string | null
  status: 'pending' | 'acknowledged' | 'rejected'
  notes?: string | null
  acted_at?: string | null
}

export interface ReportRun {
  id: number
  reference: string
  report_type: string
  report_name: string
  branch_id: number | null
  branch_name: string
  period_from: string
  period_to: string
  revision: number
  status: 'generated' | 'verified' | 'submitted' | 'acknowledged' | 'rejected' | 'final'
  audit_hash: string
  generated_by_name?: string | null
  generated_by_position?: string | null
  verified_by_name?: string | null
  submitted_at?: string | null
  acknowledged_at?: string | null
  notes?: string | null
  created_at?: string | null
  payload?: ReportDocument
  submissions?: ReportSubmission[]
}

export const reportRunApi = {
  catalogue: () => http.get<ApiEnvelope<ReportDefinition[]>>('/reports/catalogue'),

  recipients: () => http.get<ApiEnvelope<Array<{ id: number; name: string; position?: string | null }>>>('/reports/recipients'),

  list: (params?: { report_type?: string; branch_id?: number; status?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<ReportRun>>('/reports/runs', { params }),

  create: (input: { report_type: string; branch_id?: number | null; from?: string; to?: string; customer_id?: number; revision_of?: number }) =>
    http.post<ApiEnvelope<ReportRun>>('/reports/runs', input),

  get: (id: number) => http.get<ApiEnvelope<ReportRun>>(`/reports/runs/${id}`),

  document: (id: number) => http.get<ApiEnvelope<ReportDocument>>(`/reports/runs/${id}/document`),

  exportCsv: (id: number) => http.get<Blob>(`/reports/runs/${id}/export`, { responseType: 'blob' }),

  verify: (id: number) => http.post<ApiEnvelope<ReportRun>>(`/reports/runs/${id}/verify`),

  returnForRevision: (id: number, reason: string) =>
    http.post<ApiEnvelope<ReportRun>>(`/reports/runs/${id}/return`, { reason }),

  submit: (id: number, recipients: number[]) =>
    http.post<ApiEnvelope<ReportRun>>(`/reports/runs/${id}/submit`, { recipients }),

  acknowledge: (id: number, notes?: string) =>
    http.post<ApiEnvelope<ReportRun>>(`/reports/runs/${id}/acknowledge`, { notes }),

  reject: (id: number, reason: string) =>
    http.post<ApiEnvelope<ReportRun>>(`/reports/runs/${id}/reject`, { reason }),

  inbox: (params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<ReportSubmission>>('/reports/runs/inbox', { params }),

  consolidated: (reportType: string, date: string) =>
    http.get<ApiEnvelope<{
      report_name: string
      date: string
      units: Array<{ branch: string; reference: string; status: string }>
      kpis: ReportKpi[]
      missing_units: number
    }>>('/reports/consolidated', { params: { report_type: reportType, date } }),
}
