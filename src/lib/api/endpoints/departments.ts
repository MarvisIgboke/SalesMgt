import { http } from '../client'
import type { ApiEnvelope } from '../types'

export interface Department {
  id: number
  branch_ids?: number[]
  name: string
  code: string
  description?: string | null
  is_active: boolean
  staff_count?: number
  staff_members?: Array<{
    id: number
    name: string
    email: string
    is_active: boolean
  }>
  products_count?: number
  created_at?: string | null
  updated_at?: string | null
}

export interface DepartmentInput {
  name: string
  branch_ids?: number[]
  code?: string
  description?: string
  is_active?: boolean
}

export const departmentsApi = {
  list: (params?: { with_counts?: boolean }) =>
    http.get<ApiEnvelope<Department[]>>('/departments', { params }),

  create: (input: DepartmentInput) => http.post<ApiEnvelope<Department>>('/departments', input),

  update: (id: number, input: Partial<DepartmentInput>) =>
    http.put<ApiEnvelope<Department>>(`/departments/${id}`, input),

  remove: (id: number) => http.delete<ApiEnvelope<null>>(`/departments/${id}`),

  toggle: (id: number) => http.post<ApiEnvelope<Department>>(`/departments/${id}/toggle`),

  products: (id: number) => http.get<ApiEnvelope<Array<{
    id: number
    name: string
    sku?: string | null
    cost_price: number
    selling_price: number
    is_active: boolean
  }>>>(`/departments/${id}/products`),

  transactions: (id: number, params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<Array<{
      id: number
      sale_reference?: string | null
      date?: string | null
      product?: string | null
      quantity: number
      total: number
    }>>>(`/departments/${id}/transactions`, { params }),
}
