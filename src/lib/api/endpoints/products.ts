import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface Product {
  id: number
  name: string
  type?: 'product' | 'service'
  is_service?: boolean
  sku: string
  brand?: string | null
  category?: string | null
  unit?: string | null
  department_id?: number | null
  department?: string | null
  image_url?: string | null
  category_image_url?: string | null
  barcodes: string[]
  cost_price: number
  selling_price: number
  tax_rate?: number | null
  requires_expiry: boolean
  expiry_date?: string | null
  freshness_days?: number | null
  is_active: boolean
  has_variants: boolean
  variants?: ProductVariant[]
  stock_tracked?: boolean
  stock_qty?: number
  low_stock_threshold?: number | null
  stock_status?: 'in_stock' | 'low' | 'out_of_stock' | 'untracked' | 'service'
  stock_value?: number
  created_at?: string
  updated_at?: string
}

export interface ProductVariant {
  id: number
  name: string
  sku: string
  barcodes: string[]
  cost_price: number
  selling_price: number
  is_active: boolean
}

export interface ProductInput {
  name: string
  type?: 'product' | 'service'
  sku?: string
  brand?: string
  category?: string
  unit?: string
  department_id?: number | null
  barcodes?: string[]
  cost_price?: number
  selling_price?: number
  tax_rate?: number | null
  low_stock_threshold?: number | null
  requires_expiry?: boolean
  expiry_date?: string | null
  freshness_days?: number | null
  is_active?: boolean
  image?: File | null
  image_url?: string | null
}

export interface ProductBarcode {
  id: number
  barcode: string
}

export interface CatalogItem {
  id: number
  name: string
  image_url?: string | null
}

export interface CatalogStat {
  id: number
  name: string
  image_url?: string | null
  sku_count: number
  valuation: number
  margin: number
  expiry_count: number
  tax_rate: number | null
  products: string[]
}

export interface CatalogMetrics {
  sku_count: number
  valuation: number
  margin: number
  expiry_count: number
  tax_rate: number | null
  category_count: number
  brand_count: number
}

export interface CatalogOverview {
  categories: CatalogStat[]
  brands: CatalogStat[]
  metrics: CatalogMetrics
}

function toCatalogForm(input: { name: string; image?: File | null }): FormData | { name: string } {
  if (!input.image) return { name: input.name }

  const form = new FormData()
  form.append('name', input.name)
  form.append('image', input.image)
  return form
}

export const catalogApi = {
  overview: (params?: { branch_id?: number }) =>
    http.get<ApiEnvelope<CatalogOverview>>('/catalog/overview', { params }),

  categories: () => http.get<ApiEnvelope<CatalogItem[]>>('/product-categories'),
  createCategory: (input: { name: string; image?: File | null }) =>
    http.post<ApiEnvelope<CatalogItem>>(
      '/product-categories',
      toCatalogForm(input),
    ),
  updateCategory: (id: number, input: { name: string; image?: File | null }) => {
    const body = toCatalogForm(input)

    // PHP only parses multipart bodies for POST, so spoof PUT for uploads.
    if (body instanceof FormData) {
      body.append('_method', 'PUT')
      return http.post<ApiEnvelope<CatalogItem>>(`/product-categories/${id}`, body)
    }

    return http.put<ApiEnvelope<CatalogItem>>(`/product-categories/${id}`, body)
  },
  deleteCategory: (id: number) => http.delete<ApiEnvelope<null>>(`/product-categories/${id}`),

  brands: () => http.get<ApiEnvelope<CatalogItem[]>>('/product-brands'),
  createBrand: (name: string) => http.post<ApiEnvelope<CatalogItem>>('/product-brands', { name }),
  updateBrand: (id: number, name: string) =>
    http.put<ApiEnvelope<CatalogItem>>(`/product-brands/${id}`, { name }),
  deleteBrand: (id: number) => http.delete<ApiEnvelope<null>>(`/product-brands/${id}`),
}

export const productsApi = {
  list: (params?: {
    page?: number
    per_page?: number
    search?: string
    category?: string
    brand?: string
    department_id?: number
    branch_id?: number
  }) => http.get<Paginated<Product>>('/products', { params }),

  get: (id: number) => http.get<ApiEnvelope<Product>>(`/products/${id}`),

  create: (input: ProductInput | FormData) => http.post<ApiEnvelope<Product>>('/products', input),

  import: (file: File, defaultDepartmentId?: number) => {
    const form = new FormData()
    form.append('file', file)
    if (defaultDepartmentId) form.append('default_department_id', String(defaultDepartmentId))
    return http.post<ApiEnvelope<{ imported: number; failed: number; errors: string[] }>>(
      '/products/import',
      form,
    )
  },

  update: (id: number, input: Partial<ProductInput> | FormData) => {
    // PHP only parses multipart bodies for POST, so spoof PUT for uploads.
    if (input instanceof FormData) {
      input.append('_method', 'PUT')
      return http.post<ApiEnvelope<Product>>(`/products/${id}`, input)
    }

    return http.put<ApiEnvelope<Product>>(`/products/${id}`, input)
  },

  remove: (id: number) => http.delete<ApiEnvelope<null>>(`/products/${id}`),

  requestPriceChange: (id: number, input: { cost_price: number; selling_price: number; reason?: string }) =>
    http.post<ApiEnvelope<{ id: number; status: string }>>(`/products/${id}/price-request`, input),

  addBarcode: (id: number, barcode: string) =>
    http.post<ApiEnvelope<ProductBarcode>>(`/products/${id}/barcodes`, { barcode }),

  removeBarcode: (id: number, barcode: string | number) =>
    http.delete<ApiEnvelope<null>>(`/products/${id}/barcodes/${barcode}`),

  categories: () => http.get<ApiEnvelope<Array<{ id: number; name: string }>>>('/product-categories'),

  brands: () => http.get<ApiEnvelope<Array<{ id: number; name: string }>>>('/product-brands'),
}