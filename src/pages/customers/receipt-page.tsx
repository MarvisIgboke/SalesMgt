import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, ImageIcon, Printer } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { Button } from '@/components/ui/button'
import { customerReceiptApi } from '@/lib/api/endpoints/customer-invoices'
import { downloadCustomerReceiptImage, downloadCustomerReceiptPdf } from '@/features/customers/customer-receipt'
import { customerReceiptBrandedDocument } from '@/features/customers/branded-document-adapters'
import { BrandedDocumentView } from '@/features/customers/branded-document-view'
import { printPremiumDocument } from '@/features/customers/print-document'

export function CustomerReceiptPage() {
  const { id } = useParams()
  const receiptId = Number(id)
  const navigate = useNavigate()

  const receipt = useQuery({
    queryKey: ['customer-receipt', receiptId],
    queryFn: () => customerReceiptApi.document(receiptId),
  })

  if (receipt.isLoading) return <LoadingState rows={4} />
  if (receipt.isError || !receipt.data) return <ErrorState error={receipt.error} onRetry={() => receipt.refetch()} />

  const doc = receipt.data.data

  const printReceipt = () => printPremiumDocument('receipt-print')

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title={`Receipt ${doc.reference}`}
        description={doc.type === 'deposit' ? 'Deposit receipt issued to the customer.'
          : doc.type === 'refund' ? 'Deposit refund receipt issued to the customer.'
            : 'Payment receipt issued for a customer invoice.'}
      >
        <div className="flex flex-wrap gap-2">
          {doc.invoice_reference && (
            <Button variant="outline" size="sm" onClick={() => {
              const match = doc.invoice_reference?.match(/\d+$/)
              navigate(match ? `/customers/invoices/${match[0]}` : '/customers/invoices')
            }}>
              <ArrowLeft className="h-4 w-4" /> Invoice
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => void downloadCustomerReceiptPdf(doc)}>
            <Download className="h-4 w-4" /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={() => void downloadCustomerReceiptImage(doc)}>
            <ImageIcon className="h-4 w-4" /> Image
          </Button>
          <Button size="sm" onClick={printReceipt}>
            <Printer className="h-4 w-4" /> Print receipt
          </Button>
        </div>
      </PageHeader>

      <BrandedDocumentView doc={customerReceiptBrandedDocument(doc)} printClassName="receipt-print" />

      <p className="mx-auto max-w-xl text-center font-mono text-[9px] text-muted-foreground/60">
        Print view shows the receipt only. Keep this reference for reconciliation.
      </p>
    </div>
  )
}
