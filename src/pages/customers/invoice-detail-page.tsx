import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, FileText, Image as ImageIcon, Printer } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { CardList, ListCard } from '@/components/common/card-list'
import { StatusBadge } from '@/components/common/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { customerInvoiceApi } from '@/lib/api/endpoints/customer-invoices'
import { downloadInvoiceImage, downloadInvoicePdf } from '@/features/customers/invoice-export'
import { customersApi } from '@/lib/api/endpoints/customers'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber, saveBlob } from '@/lib/utils'

export function CustomerInvoiceDetailPage() {
  const { id } = useParams()
  const invoiceId = Number(id)
  const navigate = useNavigate()
  const { can } = usePermissions()
  const canIssue = can('customer_invoice.issue')
  const canCredit = can('customers.credit')
  const queryClient = useQueryClient()

  const [payOpen, setPayOpen] = useState(false)
  const [voidOpen, setVoidOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [reference, setReference] = useState('')
  const [reason, setReason] = useState('')
  const [preview, setPreview] = useState<{ title: string; lines: string[] } | null>(null)

  const invoiceQuery = useQuery({
    queryKey: ['customer-invoice', invoiceId],
    queryFn: () => customerInvoiceApi.get(invoiceId),
  })
  const documentQuery = useQuery({
    queryKey: ['customer-invoice', invoiceId, 'document'],
    queryFn: () => customerInvoiceApi.document(invoiceId),
    enabled: preview?.title === 'invoice',
  })

  const pay = useMutation({
    mutationFn: () => customersApi.pay({
      customer_id: invoiceQuery.data?.data.customer_id ?? 0,
      amount: Number(amount),
      method,
      reference: reference || undefined,
      customer_invoice_id: invoiceId,
    }),
    onSuccess: (res) => {
      toast.success(res.data.status === 'confirmed' ? 'Payment confirmed' : 'Payment queued for finance confirmation')
      setPayOpen(false)
      setAmount('')
      setReference('')
      void queryClient.invalidateQueries({ queryKey: ['customer-invoice', invoiceId] })
      void queryClient.invalidateQueries({ queryKey: ['customer-invoices'] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record payment'),
  })
  const voidInvoice = useMutation({
    mutationFn: () => customerInvoiceApi.void(invoiceId, reason),
    onSuccess: () => { toast.success('Invoice voided'); setVoidOpen(false); void queryClient.invalidateQueries({ queryKey: ['customer-invoice', invoiceId] }) },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not void invoice'),
  })

  const showDocument = () => setPreview({ title: 'invoice', lines: [] })

  if (invoiceQuery.isLoading) return <LoadingState rows={5} />
  if (invoiceQuery.isError || !invoiceQuery.data) return <ErrorState error={invoiceQuery.error} onRetry={() => invoiceQuery.refetch()} />

  const invoice = invoiceQuery.data.data

  const loadDocument = async () => {
    if (documentQuery.data?.data) return documentQuery.data.data
    const res = await customerInvoiceApi.document(invoiceId)
    return res.data
  }

  const exportPdf = async () => {
    try {
      downloadInvoicePdf(await loadDocument())
      toast.success('Invoice PDF downloaded')
    } catch {
      toast.error('Could not export PDF')
    }
  }

  const exportImage = async () => {
    try {
      await downloadInvoiceImage(await loadDocument())
      toast.success('Invoice image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }

  const exportInvoice = () => {
    const doc = documentQuery.data?.data
    if (!doc) return
    const lines = [
      `${doc.business.name ?? 'SalesMgt'}`,
      `INVOICE ${doc.reference} · ${formatDate(doc.issue_date)}`,
      `Customer: ${doc.customer.name ?? ''} (${doc.customer.account_code ?? ''})`,
      `Due: ${doc.due_date ?? '—'} · Status: ${doc.status}`,
      '',
      'REF,DESCRIPTION,QTY,UNIT,AMOUNT',
      ...doc.items.map((i) => `"${i.source_reference ?? ''}","${i.description ?? ''}","${i.quantity}","${i.unit_price}","${i.line_total}"`),
      '',
      `Subtotal: ${formatCurrency(doc.subtotal)}`,
      `Total: ${formatCurrency(doc.total)}`,
      `Paid: ${formatCurrency(doc.amount_paid)}`,
      `Balance: ${formatCurrency(doc.balance_due)}`,
    ]
    saveBlob(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }), `${doc.reference}.csv`)
  }

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title={invoice.reference} description={`Credit invoice for ${invoice.customer_name ?? 'customer'}`}>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={invoice.status} />
          <Button variant="outline" size="sm" onClick={() => navigate('/customers/invoices')}><ArrowLeft className="h-4 w-4" /> Back</Button>
          <Button variant="outline" size="sm" onClick={showDocument}><FileText className="h-4 w-4" /> View document</Button>
          <Button variant="outline" size="sm" onClick={() => void exportPdf()}><FileText className="h-4 w-4" /> PDF</Button>
          <Button variant="outline" size="sm" onClick={() => void exportImage()}><ImageIcon className="h-4 w-4" /> Image</Button>
          <Button variant="outline" size="sm" onClick={exportInvoice}><Download className="h-4 w-4" /> CSV</Button>
          {canCredit && ['issued', 'partially_paid'].includes(invoice.status) && (
            <Button size="sm" onClick={() => { setAmount(String(invoice.balance_due)); setPayOpen(true) }}>Record payment</Button>
          )}
          {canIssue && ['draft', 'issued', 'partially_paid'].includes(invoice.status) && (
            <Button variant="destructive" size="sm" onClick={() => setVoidOpen(true)}>Void</Button>
          )}
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Stat label="Total" value={formatCurrency(invoice.total)} />
        <Stat label="Paid" value={formatCurrency(invoice.amount_paid)} tone="text-success" />
        <Stat label="Balance" value={formatCurrency(invoice.balance_due)} tone="text-warning" />
        <Stat label="Due date" value={invoice.due_date ? formatDate(invoice.due_date) : '—'} />
      </div>

      <div className="space-y-2">
        <p className="text-sm font-semibold">Invoice lines</p>
        <CardList>
          {(invoice.items ?? []).map((item) => (
            <ListCard
              key={item.id}
              title={item.source_reference ?? item.description ?? `Line ${item.line_no}`}
              subtitle={item.description ?? 'Invoice line'}
              meta={<span className="font-mono text-sm font-bold">{formatCurrency(item.line_total)}</span>}
              fields={[
                { label: 'Line', value: `#${item.line_no}`, mono: true },
                { label: 'Qty', value: formatNumber(item.quantity), mono: true },
                { label: 'Unit price', value: formatCurrency(item.unit_price), mono: true },
              ]}
            />
          ))}
        </CardList>
      </div>

      {(invoice.receipts ?? []).length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Receipts</p>
          <CardList>
            {invoice.receipts!.map((receipt) => (
              <ListCard
                key={receipt.id}
                title={receipt.reference}
                subtitle={`${formatDateTime(receipt.issued_at ?? receipt.receipt_date)} · ${receipt.method ?? 'payment'}`}
                meta={<Badge variant="success">{formatCurrency(receipt.amount)}</Badge>}
                fields={[{ label: 'Customer', value: receipt.customer_name ?? '—' }]}
                actions={
                  <Button variant="ghost" size="sm" onClick={() => navigate(`/customers/receipts/${receipt.id}`)}>
                    <Printer className="h-3.5 w-3.5" /> View receipt
                  </Button>
                }
              />
            ))}
          </CardList>
        </div>
      )}

      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Record payment</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Amount</Label>
              <Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Method</Label>
              <select value={method} onChange={(e) => setMethod(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="card">Card</option>
                <option value="wallet">Wallet</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Reference (optional)</Label>
              <Input value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayOpen(false)}>Cancel</Button>
            <Button loading={pay.isPending} disabled={Number(amount) <= 0} onClick={() => pay.mutate()}>Confirm payment</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={voidOpen} onOpenChange={setVoidOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Void invoice</DialogTitle></DialogHeader>
          <div className="grid gap-1.5">
            <Label>Reason</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. issued in error" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoidOpen(false)}>Cancel</Button>
            <Button variant="destructive" loading={voidInvoice.isPending} disabled={!reason.trim()} onClick={() => voidInvoice.mutate()}>Void invoice</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{preview?.title ?? 'Document'}</DialogTitle></DialogHeader>
          {preview?.title === 'invoice' && documentQuery.isLoading && <LoadingState rows={4} />}
          {preview?.title === 'invoice' && documentQuery.data && (
            <div className="space-y-1 font-mono text-xs">
              <p className="font-bold">{documentQuery.data.data.business.name ?? 'SalesMgt'}</p>
              <p>INVOICE {documentQuery.data.data.reference} · {formatDate(documentQuery.data.data.issue_date)}</p>
              <p>Customer: {documentQuery.data.data.customer.name ?? ''}</p>
              <p>Due: {documentQuery.data.data.due_date ?? '—'}</p>
              <div className="my-3 border-t border-border pt-2">
                {documentQuery.data.data.items.map((item) => (
                  <p key={item.id} className="flex justify-between gap-2">
                    <span className="truncate">{item.description}</span>
                    <span>{formatCurrency(item.line_total)}</span>
                  </p>
                ))}
              </div>
              <p className="text-right font-bold">Total {formatCurrency(documentQuery.data.data.total)}</p>
              <p className="text-right">Balance {formatCurrency(documentQuery.data.data.balance_due)}</p>
            </div>
          )}
          {preview?.title !== 'invoice' && (
            <div className="space-y-1 font-mono text-xs">
              {preview?.lines.map((line, index) => <p key={index}>{line || '\u00a0'}</p>)}
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setPreview(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}
