import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export type ReviewStatus = 'pending' | 'seen' | 'confirmed' | 'mismatch' | 'missing_evidence' | 'disputed' | 'not_applicable'

export const FINANCIAL_AUDIT_CATEGORIES = [
  { key: 'sale_payment', label: 'Sales Payments' },
  { key: 'customer_deposit', label: 'Customer Deposits' },
  { key: 'customer_refund', label: 'Customer Refunds' },
  { key: 'customer_charge', label: 'Customer Charges' },
  { key: 'supplier_payment', label: 'Supplier Payments' },
  { key: 'expense', label: 'Expense Entries' },
  { key: 'salary', label: 'Salaries' },
  { key: 'petty_cash', label: 'Petty Cash Movements' },
  { key: 'bank_reconciliation', label: 'Bank Reconciliations' },
] as const

export type FinancialAuditCategory = (typeof FINANCIAL_AUDIT_CATEGORIES)[number]['key']

export interface FinancialAuditLine {
  id: number
  source_type: FinancialAuditCategory
  source_id: number | null
  direction: 'inflow' | 'outflow' | null
  sale_id: number | null
  payment_id: number | null
  sale_reference: string
  sale_date: string
  description?: string | null
  counterparty?: string | null
  customer_name?: string | null
  sales_rep?: string | null
  branch?: string | null
  amount: number
  payment_method?: string | null
  sale_status?: string | null
  payment_status?: string | null
  review_status: ReviewStatus
  bank_reference?: string | null
  bank_statement_date?: string | null
  bank_amount?: number | null
  bank_variance?: number | null
  comment?: string | null
  evidence_path?: string | null
  reviewed_by?: number | null
  reviewed_at?: string | null
  seen_at?: string | null
  seen_by?: number | null
}

export interface FinancialAudit {
  id: number
  reference: string
  title: string
  categories: FinancialAuditCategory[]
  branch_id: number | null
  period_from: string
  period_to: string
  auditor_id: number | null
  auditor_name?: string | null
  status: 'draft' | 'submitted' | 'finalized' | 'cancelled'
  summary: {
    lines: number
    seen: number
    reviewed: number
    by_status: Record<ReviewStatus, number>
    total_value: number
    reviewed_value: number
    mismatch_value: number
    disputed_value: number
    bank_variance: number
    evidence_count: number
    evidence_pct: number
    variance_rows_posted?: number
  }
  submitted_at?: string | null
  finalized_by?: number | null
  finalized_by_name?: string | null
  finalized_at?: string | null
  notes?: string | null
  cancel_reason?: string | null
  created_at?: string | null
  lines?: FinancialAuditLine[]
  audit_hash?: string
}

export interface FinancialAuditVariance {
  id: number
  financial_audit_id: number
  audit_reference?: string | null
  financial_audit_line_id: number | null
  category: string
  reference: string
  description?: string | null
  direction?: 'inflow' | 'outflow' | null
  system_amount: number
  bank_amount?: number | null
  variance: number
  review_status: ReviewStatus
  transaction_date?: string | null
  comment?: string | null
  posted_by?: number | null
  created_at?: string | null
}

export const financialAuditsApi = {
  list: (params?: { page?: number; per_page?: number; status?: string; branch_id?: number; from?: string; to?: string }) =>
    http.get<Paginated<FinancialAudit>>('/financial-audits', { params }),

  create: (input: { title: string; categories?: FinancialAuditCategory[]; period_from: string; period_to: string; branch_id?: number }) =>
    http.post<ApiEnvelope<FinancialAudit>>('/financial-audits', input),

  get: (id: number | string) => http.get<ApiEnvelope<FinancialAudit>>(`/financial-audits/${id}`),

  variances: (params?: { page?: number; per_page?: number; audit_id?: number; category?: string; from?: string; to?: string }) =>
    http.get<Paginated<FinancialAuditVariance>>('/financial-audits/variances', { params }),

  review: (
    id: number | string,
    lineId: number,
    input: {
      review_status: ReviewStatus
      bank_reference?: string
      bank_statement_date?: string
      bank_amount?: number
      comment?: string
      evidence?: File | null
    },
  ) => {
    if (!input.evidence) {
      return http.put<ApiEnvelope<FinancialAuditLine>>(
        `/financial-audits/${id}/lines/${lineId}`,
        input,
      )
    }
    const form = new FormData()
    Object.entries(input).forEach(([key, value]) => {
      if (key !== 'evidence' && value !== undefined) form.append(key, String(value))
    })
    form.append('evidence', input.evidence)
    form.append('_method', 'PUT')
    return http.post<ApiEnvelope<FinancialAuditLine>>(
      `/financial-audits/${id}/lines/${lineId}`,
      form,
    )
  },

  submit: (id: number | string) => http.post<ApiEnvelope<FinancialAudit>>(`/financial-audits/${id}/submit`),
  finalize: (id: number | string, notes?: string) =>
    http.post<ApiEnvelope<FinancialAudit>>(`/financial-audits/${id}/finalize`, { notes }),
  cancel: (id: number | string, reason?: string) =>
    http.post<ApiEnvelope<FinancialAudit>>(`/financial-audits/${id}/cancel`, { reason }),

  export: (id: number | string) => http.get<Blob>(`/financial-audits/${id}/export`, { responseType: 'blob' }),
}
