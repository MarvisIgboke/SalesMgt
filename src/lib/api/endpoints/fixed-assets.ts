import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface FixedAsset {
  id: number
  code: string
  name: string
  category?: string | null
  branch_id: number | null
  chart_account_code?: string | null
  acquisition_date: string
  cost: number
  residual_value: number
  useful_life_months: number
  monthly_depreciation: number
  accumulated_depreciation: number
  net_book_value: number
  status: 'active' | 'disposed'
  disposal_date?: string | null
  disposal_proceeds?: number | null
}

export interface DepreciationRow extends FixedAsset {
  amount: number
  expense_account_id: number
}

export interface DepreciationRun {
  id: number
  period: string
  total_amount: number
  asset_count: number
  status: string
  created_by_name?: string | null
  created_at?: string | null
}

export const fixedAssetsApi = {
  assets: () => http.get<ApiEnvelope<FixedAsset[]>>('/fixed-assets'),

  create: (input: {
    asset_code: string
    name: string
    category?: string
    branch_id?: number
    chart_account_id?: number
    accumulated_account_id?: number
    expense_account_id?: number
    acquisition_date?: string
    cost: number
    residual_value?: number
    useful_life_months: number
  }) => http.post<ApiEnvelope<FixedAsset>>('/fixed-assets', input),

  update: (id: number, input: Partial<{ name: string; category: string | null }>) =>
    http.put<ApiEnvelope<FixedAsset>>(`/fixed-assets/${id}`, input),

  dispose: (id: number, input: { date?: string; proceeds?: number }) =>
    http.post<ApiEnvelope<FixedAsset>>(`/fixed-assets/${id}/dispose`, input),

  preview: (period?: string) =>
    http.get<ApiEnvelope<DepreciationRow[]>>('/fixed-assets/depreciation/preview', { params: { period } }),

  runs: (params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<DepreciationRun>>('/fixed-assets/depreciation/runs', { params }),

  run: (period: string) =>
    http.post<ApiEnvelope<DepreciationRun>>('/fixed-assets/depreciation/run', { period }),
}
