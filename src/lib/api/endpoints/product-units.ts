import { http } from '../client'
import type { ApiEnvelope } from '../types'

export interface ProductUnit {
  id: number
  product_id: number
  unit_id: number | null
  name: string
  conversion_factor: number
  is_base: boolean
  cost_price: number | null
  selling_price: number | null
  barcode: string | null
  is_active: boolean
}

export const productUnitsApi = {
  list: (productId: number) => http.get<ApiEnvelope<ProductUnit[]>>(`/products/${productId}/units`),

  create: (
    productId: number,
    input: { name: string; conversion_factor: number; cost_price?: number; selling_price?: number; barcode?: string },
  ) => http.post<ApiEnvelope<ProductUnit>>(`/products/${productId}/units`, input),

  update: (
    productId: number,
    unitId: number,
    input: { conversion_factor?: number; cost_price?: number | null; selling_price?: number | null; barcode?: string; is_active?: boolean },
  ) => http.put<ApiEnvelope<ProductUnit>>(`/products/${productId}/units/${unitId}`, input),

  deactivate: (productId: number, unitId: number) =>
    http.delete<ApiEnvelope<null>>(`/products/${productId}/units/${unitId}`),
}
