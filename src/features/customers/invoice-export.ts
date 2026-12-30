import type { CustomerInvoiceDocument } from '@/lib/api/endpoints/customer-invoices'
import { downloadBrandedDocumentImage, downloadBrandedDocumentPdf } from '@/lib/branded-document'
import { customerInvoiceBrandedDocument, fetchBusinessDocumentMeta } from './branded-document-adapters'

/** Export the invoice PDF using the shared branded document template. */
export async function downloadInvoicePdf(doc: CustomerInvoiceDocument): Promise<void> {
  const meta = await fetchBusinessDocumentMeta()
  await downloadBrandedDocumentPdf(customerInvoiceBrandedDocument(doc), meta, doc.reference)
}

/** Export the invoice PNG using the shared branded document template. */
export async function downloadInvoiceImage(doc: CustomerInvoiceDocument): Promise<void> {
  const meta = await fetchBusinessDocumentMeta()
  await downloadBrandedDocumentImage(customerInvoiceBrandedDocument(doc), meta, doc.reference)
}
