import type { CustomerReceiptDocument } from '@/lib/api/endpoints/customer-invoices'
import { downloadBrandedDocumentImage, downloadBrandedDocumentPdf } from '@/lib/branded-document'
import { customerReceiptBrandedDocument, fetchBusinessDocumentMeta } from './branded-document-adapters'

/** Export the receipt PDF using the shared branded document template. */
export async function downloadCustomerReceiptPdf(doc: CustomerReceiptDocument): Promise<void> {
  const meta = await fetchBusinessDocumentMeta()
  await downloadBrandedDocumentPdf(customerReceiptBrandedDocument(doc), meta, doc.reference)
}

/** Export the receipt PNG using the shared branded document template. */
export async function downloadCustomerReceiptImage(doc: CustomerReceiptDocument): Promise<void> {
  const meta = await fetchBusinessDocumentMeta()
  await downloadBrandedDocumentImage(customerReceiptBrandedDocument(doc), meta, doc.reference)
}
