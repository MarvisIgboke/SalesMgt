import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface AuditLine {
  id: number
  product_id: number | null
  variant_id: number | null
  vault?: string | null
  batch_id?: number | null
  batch_number?: string | null
  expiry_date?: string | null
  freshness_date?: string | null
  product_name: string
  sku: string | null
  category: string | null
  system_qty: number
  counted_qty: number | null
  variance_qty: number
  unit_cost: number
  system_value: number
  counted_value: number
  variance_value: number
  note: string | null
}

export interface AuditSummary {
  line_count: number
  counted_lines: number
  discrepancy_count: number
  variance_qty: number
  absolute_variance_qty: number
  variance_value: number
  absolute_variance_value: number
}

export interface Audit {
  id: number
  reference: string
  branch_id: number | null
  branch_name?: string | null
  vault?: string | null
  vault_label?: string | null
  auditor_id: number | null
  auditor_name?: string | null
  audit_date: string
  status: 'draft' | 'submitted' | 'executed' | 'cancelled'
  general_findings: string | null
  recommendations: string | null
  summary: AuditSummary
  system_snapshot_at: string | null
  submitted_at: string | null
  executed_by?: number | null
  executed_by_name?: string | null
  executed_at: string | null
  cancel_reason?: string | null
  created_at?: string | null
  lines?: AuditLine[]
  executions?: Array<{
    id: number
    audit_line_id: number
    product_name?: string | null
    quantity: number
    stock_adjustment_id: number | null
    reference: string | null
    created_at?: string | null
  }>
  audit_hash?: string
}

export const auditsApi = {
  list: (params?: {
    page?: number
    per_page?: number
    status?: string
    branch_id?: number
    vault?: string
    from?: string
    to?: string
  }) => http.get<Paginated<Audit>>('/audits', { params }),

  get: (id: number | string) => http.get<ApiEnvelope<Audit>>(`/audits/${id}`),

  create: (input: { branch_id?: number; vault?: string; audit_date?: string }) =>
    http.post<ApiEnvelope<Audit>>('/audits', input),

  update: (
    id: number | string,
    input: {
      general_findings?: string
      recommendations?: string
      lines?: Array<{ id: number; counted_qty: number | null; note?: string }>
    },
  ) => http.put<ApiEnvelope<Audit>>(`/audits/${id}`, input),

  submit: (id: number | string) => http.post<ApiEnvelope<Audit>>(`/audits/${id}/submit`),
  execute: (id: number | string) => http.post<ApiEnvelope<Audit>>(`/audits/${id}/execute`),
  cancel: (id: number | string, reason?: string) =>
    http.post<ApiEnvelope<Audit>>(`/audits/${id}/cancel`, { reason }),

  export: (id: number | string) =>
    http.get<Blob>(`/audits/${id}/export`, { responseType: 'blob' }),
}
