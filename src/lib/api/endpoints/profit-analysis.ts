import { http } from '../client'
import type { ApiEnvelope } from '../types'
import type { ChartDatum } from './customers'

export interface ProductProfitRow {
  product_id: number | null
  product_name: string
  sku: string | null
  department_id: number | null
  department_name: string
  current_cost_price: number
  current_selling_price: number
  units_sold: number
  sales_count: number
  revenue: number
  cost: number
  profit: number
  margin_pct: number
  last_sold_at: string | null
}

export interface DepartmentProfitRow {
  label: string
  revenue: number
  cost: number
  profit: number
  units: number
}

export interface ProductProfitAnalysis {
  stats: {
    total_revenue: number
    total_cost: number
    total_profit: number
    profit_margin_pct: number
    units_sold: number
    products_sold: number
    avg_profit_per_unit: number
    top_product: ProductProfitRow | null
  }
  charts: {
    profit_share: ChartDatum[]
    monthly_revenue: ChartDatum[]
    monthly_profit: ChartDatum[]
    margin_trend: ChartDatum[]
    top_products: ChartDatum[]
  }
  products: ProductProfitRow[]
  departments: DepartmentProfitRow[]
  departments_list: Array<{ id: number; name: string }>
  products_list: Array<{ id: number; name: string; sku?: string | null; department_id?: number | null }>
  filters: {
    from: string
    to: string
    product_id: number | null
    department_id: number | null
    branch_id: number | null
  }
}

export const profitAnalysisApi = {
  get: (params?: { from?: string; to?: string; product_id?: number; department_id?: number }) =>
    http.get<ApiEnvelope<ProductProfitAnalysis>>('/sales/profit-analysis', { params }),
}
