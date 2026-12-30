import { downloadBrandedDocumentImage, downloadBrandedDocumentPdf } from '@/lib/branded-document'
import { fetchBusinessDocumentMeta, supplierDocumentBrandedDocument } from '@/features/customers/branded-document-adapters'

export interface SupplierDocumentData {
  document_name: string
  reference: string
  date: string
  business_name?: string | null
  business_address?: string | null
  user_name?: string | null
  user_position?: string | null
  supplier: { name?: string; address?: string; email?: string; phone?: string }
  fields?: Array<{ label: string; value: unknown }>
  columns?: string[]
  rows?: Array<Record<string, unknown>>
  totals?: Array<{ label: string; value: number }>
  notes?: string | null
}

/** Export supplier invoices, receipts and statements with the shared branded template. */
export async function downloadSupplierDocumentPdf(doc: SupplierDocumentData, filename: string): Promise<void> {
  const meta = {
    ...await fetchBusinessDocumentMeta(),
    business_name: doc.business_name,
    business_address: doc.business_address,
  }
  await downloadBrandedDocumentPdf(supplierDocumentBrandedDocument(doc), meta, filename)
}

export async function downloadSupplierDocumentImage(doc: SupplierDocumentData, filename: string): Promise<void> {
  const meta = {
    ...await fetchBusinessDocumentMeta(),
    business_name: doc.business_name,
    business_address: doc.business_address,
  }
  await downloadBrandedDocumentImage(supplierDocumentBrandedDocument(doc), meta, filename)
}
