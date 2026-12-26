import type { Product } from '@/lib/api/endpoints/products'
import { toast } from '@/components/ui/sonner'

/** Pre-fills every product; only the quantity column is left for the user to enter. */
export function downloadPoImportTemplate({
  products,
  branchName = '',
  supplierName = '',
  expectedAt = '',
  notes = '',
  reference = 'PO-IMPORT-1',
}: {
  products: Product[]
  branchName?: string
  supplierName?: string
  expectedAt?: string
  notes?: string
  reference?: string
}): number {
  const headers = [
    'reference', 'supplier', 'branch', 'expected_at', 'notes',
    'product', 'product_name', 'quantity', 'unit', 'unit_cost',
    'manufacturing_date', 'expiry_date', 'freshness_date',
  ]
  const rows = products.map((product) => [
    reference,
    supplierName,
    branchName,
    expectedAt,
    notes,
    product.sku,
    product.name,
    '', // Only column the user needs to fill.
    product.unit ?? '',
    product.cost_price,
    '',
    product.expiry_date ?? '',
    product.freshness_days
      ? new Date(Date.now() + product.freshness_days * 86400000).toISOString().slice(0, 10)
      : '',
  ])
  const csv = [headers, ...rows]
    .map((row) => row.map((cell) => {
      const text = String(cell ?? '')
      return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
    }).join(','))
    .join('\r\n')
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  const filename = `salesmgt-po-prefilled-${Date.now()}.csv`
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  toast.success(`${filename} · ${rows.length} products pre-filled — enter quantities and upload back`)
  return rows.length
}
