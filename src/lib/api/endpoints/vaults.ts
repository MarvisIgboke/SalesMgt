import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export type VaultKey = 'pos_sale' | 'store' | 'expired_damaged'
export type ChartPoint = { label: string; value: number; color?: string }

export interface VaultMeta {
  key: VaultKey
  label: string
  owner: string
  color: string
}

export interface VaultStat {
  vault: VaultKey
  label: string
  owner: string
  color: string
  quantity: number
  amount: number
  product_count: number
  batches: number
  expiring_batches: number
  expiring_qty: number
  expired_batches: number
  expired_qty: number
}

export interface VaultPerformance {
  vault: VaultKey
  label: string
  in_qty: number
  in_amount: number
  out_qty: number
  out_amount: number
  net_qty: number
  transactions: number
  turnover: number
  expiry_risk_pct: number
}

export interface VaultBatchRow {
  batch_id: number
  vault: VaultKey
  product_id: number
  product_name: string
  sku: string
  variant_id: number | null
  variant_name: string | null
  batch_number: string | null
  expiry_date: string | null
  freshness_date: string | null
  expiry_status: 'healthy' | 'expiring' | 'expired'
  quantity: number
  cost_price: number
  amount: number
  branch_id: number
}

export interface VaultAllProductRow {
  product_id: number
  product_name: string
  sku: string
  variant_id: number | null
  variant_name: string | null
  quantity: number
  amount: number
  batches: number
  low_stock_threshold?: number | null
  by_vault: Record<VaultKey, number>
}

export interface VaultTransferItem {
  id: number
  product_id: number
  product_name?: string | null
  variant_id: number | null
  variant_name?: string | null
  batch_id: number | null
  batch_number?: string | null
  quantity: number
}

export interface VaultTransfer {
  id: number
  reference: string
  branch_id: number
  branch_name?: string | null
  from_vault: VaultKey
  from_label: string
  to_vault: VaultKey
  to_label: string
  status: 'pending' | 'approved' | 'rejected'
  reason?: string | null
  notes?: string | null
  rejection_reason?: string | null
  requested_by?: number | null
  requested_by_name?: string | null
  approved_by_name?: string | null
  created_at?: string | null
  decided_at?: string | null
  items: VaultTransferItem[]
}

export interface VaultDashboard {
  vaults: VaultMeta[]
  stats: Record<VaultKey, VaultStat>
  performance: VaultPerformance[]
  pending_transfers: VaultTransfer[]
  charts: {
    value_share: ChartPoint[]
    monthly_in: ChartPoint[]
    monthly_out: ChartPoint[]
    net_movement: ChartPoint[]
  }
  vault_lists: Record<VaultKey, VaultBatchRow[]>
  all_products: VaultAllProductRow[]
  filters: { from: string; to: string; branch_id: number | null }
  totals: {
    quantity: number
    amount: number
    product_count: number
    pending_transfers: number
  }
}

export const vaultApi = {
  dashboard: (params?: { from?: string; to?: string; branch_id?: number }) =>
    http.get<ApiEnvelope<VaultDashboard>>('/vaults/dashboard', { params }),

  transfers: (params?: { status?: string; branch_id?: number; page?: number; per_page?: number }) =>
    http.get<Paginated<VaultTransfer>>('/vaults/transfers', { params }),

  requestTransfer: (input: {
    branch_id?: number
    from_vault: VaultKey
    to_vault: VaultKey
    reason?: string
    notes?: string
    items: Array<{ product_id: number; variant_id?: number | null; batch_id?: number | null; quantity: number }>
  }) => http.post<ApiEnvelope<VaultTransfer>>('/vaults/transfers', input),

  decideTransfer: (id: number, decision: 'approved' | 'rejected', notes?: string) =>
    http.post<ApiEnvelope<VaultTransfer>>(`/vaults/transfers/${id}/decide`, { decision, notes }),
}
