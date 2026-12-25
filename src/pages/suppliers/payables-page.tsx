import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FileText, Plus } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Pagination } from '@/components/common/pagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { supplierPayableApi } from '@/lib/api/endpoints/supplier-payables'
import { purchasingApi } from '@/lib/api/endpoints/purchasing'
import { suppliersApi } from '@/lib/api/endpoints/suppliers'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency, formatDate } from '@/lib/utils'

type LineInput = {
  description: string
  quantity: string
  unit_price: string
  tax_rate: string
  product_id?: string
  source_type?: string
  source_id?: string
  sku?: string
  product_name?: string
}

export function SupplierPayablesPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const scopedSupplierId = searchParams.get('supplier_id') ?? ''
  const { can } = usePermissions()
  const canCreate = can('purchases.create')
  const queryClient = useQueryClient()

  const [invPage, setInvPage] = useState(1)
  const [payPage, setPayPage] = useState(1)
  const [notePage, setNotePage] = useState(1)
  const [ledgerPage, setLedgerPage] = useState(1)
  const [ledgerSupplier, setLedgerSupplier] = useState(scopedSupplierId)
  const [invoiceOpen, setInvoiceOpen] = useState(false)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)

  const [invSupplier, setInvSupplier] = useState(scopedSupplierId)
  const [poId, setPoId] = useState('')
  const [invNumber, setInvNumber] = useState('')
  const [invIssue, setInvIssue] = useState('')
  const [invDue, setInvDue] = useState('')
  const [lines, setLines] = useState<LineInput[]>([{ description: '', quantity: '1', unit_price: '', tax_rate: '0' }])

  const purchaseOrders = useQuery({
    queryKey: ['purchasing', 'orders', 'invoice-picker', invSupplier],
    queryFn: () => purchasingApi.orders({ supplier_id: Number(invSupplier), per_page: 100 }),
    enabled: invoiceOpen && !!invSupplier,
  })
  const purchaseItems = useQuery({
    queryKey: ['supplier', 'purchase-items', invSupplier, poId],
    queryFn: () => supplierPayableApi.purchaseItems(Number(invSupplier), poId ? Number(poId) : undefined),
    enabled: invoiceOpen && !!invSupplier && !!poId,
  })

  const [paySupplier, setPaySupplier] = useState(scopedSupplierId)
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState('')
  const [payMethod, setPayMethod] = useState('cash')
  const [payAttachment, setPayAttachment] = useState<File | null>(null)

  const [noteSupplier, setNoteSupplier] = useState(scopedSupplierId)
  const [noteAmount, setNoteAmount] = useState('')
  const [noteReason, setNoteReason] = useState('')

  const suppliers = useQuery({ queryKey: ['suppliers', 'picker'], queryFn: () => suppliersApi.list({ per_page: 100 }) })
  const invoices = useQuery({
    queryKey: ['supplier', 'invoices', invPage, scopedSupplierId],
    queryFn: () => supplierPayableApi.invoices({
      page: invPage, per_page: LIST_PAGE_SIZE,
      supplier_id: scopedSupplierId ? Number(scopedSupplierId) : undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const payments = useQuery({
    queryKey: ['supplier', 'payments', payPage, scopedSupplierId],
    queryFn: () => supplierPayableApi.payments({
      page: payPage, per_page: LIST_PAGE_SIZE,
      supplier_id: scopedSupplierId ? Number(scopedSupplierId) : undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const notes = useQuery({
    queryKey: ['supplier', 'credit-notes', notePage, scopedSupplierId],
    queryFn: () => supplierPayableApi.creditNotes({
      page: notePage, per_page: LIST_PAGE_SIZE,
      supplier_id: scopedSupplierId ? Number(scopedSupplierId) : undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const ledger = useQuery({
    queryKey: ['supplier', 'ledger', ledgerSupplier, ledgerPage],
    queryFn: () => supplierPayableApi.ledger(Number(ledgerSupplier), { page: ledgerPage, per_page: LIST_PAGE_SIZE }),
    enabled: !!ledgerSupplier,
    placeholderData: (prev) => prev,
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['supplier'] })

  const createInvoice = useMutation({
    mutationFn: () => supplierPayableApi.createInvoice({
      supplier_id: Number(invSupplier),
      purchase_order_id: poId ? Number(poId) : undefined,
      invoice_number: invNumber || undefined,
      issue_date: invIssue || undefined,
      due_date: invDue || undefined,
      items: lines.map((line) => ({
        description: line.description,
        product_id: line.product_id ? Number(line.product_id) : undefined,
        source_type: line.source_type,
        source_id: line.source_id ? Number(line.source_id) : undefined,
        sku: line.sku,
        quantity: Number(line.quantity),
        unit_price: Number(line.unit_price),
        tax_rate: Number(line.tax_rate),
      })),
    }),
    onSuccess: (res) => {
      toast.success('Supplier invoice created as draft')
      setInvoiceOpen(false)
      setInvNumber(''); setLines([{ description: '', quantity: '1', unit_price: '', tax_rate: '0' }])
      reload()
      navigate(`/suppliers/invoices/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create invoice'),
  })
  const recordPayment = useMutation({
    mutationFn: () => {
      const base = {
        supplier_id: Number(paySupplier),
        amount: Number(payAmount),
        payment_date: payDate || undefined,
        method: payMethod,
      }
      if (! payAttachment) return supplierPayableApi.recordPayment(base)
      const form = new FormData()
      Object.entries(base).forEach(([key, value]) => {
        if (value !== undefined) form.append(key, String(value))
      })
      form.append('attachment', payAttachment)
      return supplierPayableApi.recordPayment(form)
    },
    onSuccess: (res) => {
      toast.success('Payment recorded and receipt issued')
      setPaymentOpen(false); setPayAmount(''); setPayAttachment(null)
      reload()
      navigate(`/suppliers/payments/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record payment'),
  })
  const createNote = useMutation({
    mutationFn: () => supplierPayableApi.createCreditNote({
      supplier_id: Number(noteSupplier), amount: Number(noteAmount), reason: noteReason || undefined,
    }),
    onSuccess: () => {
      toast.success('Credit note created as draft')
      setNoteOpen(false); setNoteAmount(''); setNoteReason('')
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create credit note'),
  })

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="Supplier Payables"
        description={scopedSupplierId
          ? `Scoped to ${suppliers.data?.data.find((s) => String(s.id) === scopedSupplierId)?.name ?? `supplier #${scopedSupplierId}`}`
          : 'Invoices, part-payments, receipts, credit notes and the supplier ledger.'}
      >
        {scopedSupplierId && (
          <Button size="sm" variant="outline" onClick={() => navigate('/suppliers/payables')}>Show all suppliers</Button>
        )}
        {canCreate && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setNoteOpen(true)}>Credit note</Button>
            <Button size="sm" variant="outline" onClick={() => setPaymentOpen(true)}>Record payment</Button>
            <Button size="sm" onClick={() => setInvoiceOpen(true)}><Plus className="h-4 w-4" /> New invoice</Button>
          </div>
        )}
      </PageHeader>

      <Tabs defaultValue="invoices">
        <TabsList>
          <TabsTrigger value="invoices">Invoices</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="notes">Credit notes</TabsTrigger>
          <TabsTrigger value="ledger">Ledger</TabsTrigger>
        </TabsList>

        <TabsContent value="invoices" className="space-y-3">
          {invoices.isLoading && <LoadingState rows={4} />}
          {invoices.isError && <ErrorState error={invoices.error} onRetry={() => invoices.refetch()} />}
          {!invoices.isLoading && (invoices.data?.data ?? []).length === 0 && (
            <EmptyState title="No supplier invoices" description="Create an invoice to record what a supplier billed you." icon={<FileText className="h-6 w-6" />} />
          )}
          <CardList>
            {(invoices.data?.data ?? []).map((invoice) => (
              <ListCard
                key={invoice.id}
                title={<button type="button" className="text-left hover:text-primary hover:underline" onClick={() => navigate(`/suppliers/invoices/${invoice.id}`)}>{invoice.reference}</button>}
                subtitle={`${invoice.supplier_name ?? 'Supplier'} · ${invoice.invoice_number}`}
                meta={<StatusBadge status={invoice.status} />}
                fields={[
                  { label: 'Issue', value: invoice.issue_date ? formatDate(invoice.issue_date) : '—' },
                  { label: 'Due', value: invoice.due_date ? formatDate(invoice.due_date) : '—' },
                  { label: 'Total', value: formatCurrency(invoice.total), mono: true },
                  { label: 'Balance', value: formatCurrency(invoice.balance_due), mono: true, tone: 'text-warning' },
                ]}
                actions={<Button variant="ghost" size="sm" onClick={() => navigate(`/suppliers/invoices/${invoice.id}`)}>Open</Button>}
              />
            ))}
          </CardList>
          <Pagination page={invPage} lastPage={invoices.data?.meta?.last_page ?? 1} total={invoices.data?.meta?.total} totalLabel="invoices" isFetching={invoices.isFetching} onPageChange={setInvPage} />
        </TabsContent>

        <TabsContent value="payments" className="space-y-3">
          {payments.isLoading && <LoadingState rows={4} />}
          {payments.isError && <ErrorState error={payments.error} onRetry={() => payments.refetch()} />}
          <CardList>
            {(payments.data?.data ?? []).map((payment) => (
              <ListCard
                key={payment.id}
                title={<button type="button" className="text-left hover:text-primary hover:underline" onClick={() => navigate(`/suppliers/payments/${payment.id}`)}>{payment.reference}</button>}
                subtitle={`${payment.supplier_name ?? 'Supplier'} · ${payment.payment_date ? formatDate(payment.payment_date) : ''}`}
                meta={<StatusBadge status={payment.status} />}
                fields={[
                  { label: 'Amount', value: formatCurrency(payment.amount), mono: true },
                  { label: 'Method', value: payment.method ?? '—' },
                  { label: 'Unapplied', value: formatCurrency(payment.unapplied_amount), mono: true },
                  { label: 'Allocations', value: String(payment.allocations?.length ?? 0), mono: true },
                ]}
                actions={<Button variant="ghost" size="sm" onClick={() => navigate(`/suppliers/payments/${payment.id}`)}>Open</Button>}
              />
            ))}
          </CardList>
          <Pagination page={payPage} lastPage={payments.data?.meta?.last_page ?? 1} total={payments.data?.meta?.total} totalLabel="payments" isFetching={payments.isFetching} onPageChange={setPayPage} />
        </TabsContent>

        <TabsContent value="notes" className="space-y-3">
          {notes.isLoading && <LoadingState rows={3} />}
          <CardList>
            {(notes.data?.data ?? []).map((note) => (
              <ListCard
                key={note.id}
                title={note.reference}
                subtitle={`${note.supplier_name ?? 'Supplier'} · ${note.reason ?? 'Credit note'}`}
                meta={<StatusBadge status={note.status} />}
                fields={[
                  { label: 'Date', value: formatDate(note.issue_date) },
                  { label: 'Amount', value: formatCurrency(note.amount), mono: true },
                ]}
              />
            ))}
          </CardList>
          <Pagination page={notePage} lastPage={notes.data?.meta?.last_page ?? 1} total={notes.data?.meta?.total} totalLabel="credit notes" isFetching={notes.isFetching} onPageChange={setNotePage} />
        </TabsContent>

        <TabsContent value="ledger" className="space-y-3">
          <Card>
            <CardContent className="flex flex-wrap items-end justify-between gap-3 pt-4">
              <div className="grid gap-1.5">
                <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Supplier ledger</Label>
                <select
                  value={ledgerSupplier}
                  onChange={(e) => { setLedgerSupplier(e.target.value); setLedgerPage(1) }}
                  className="h-9 w-56 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">Select a supplier</option>
                  {(suppliers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              {ledgerSupplier && (
                <Button variant="outline" size="sm" onClick={() => navigate(`/suppliers/ledger?supplier_id=${ledgerSupplier}`)}>
                  Open statement
                </Button>
              )}
            </CardContent>
          </Card>

          {!ledgerSupplier && (
            <Card>
              <CardContent className="pt-4 text-sm text-muted-foreground">
                Select a supplier to view their running balance ledger and statement.
              </CardContent>
            </Card>
          )}
          {ledgerSupplier && ledger.isLoading && <LoadingState rows={4} />}
          {ledgerSupplier && ledger.isError && <ErrorState error={ledger.error} onRetry={() => ledger.refetch()} />}
          {ledgerSupplier && !ledger.isLoading && (ledger.data?.data ?? []).length === 0 && (
            <EmptyState title="No ledger entries" description="Invoices and payments will appear here." />
          )}
          <CardList>
            {(ledger.data?.data ?? []).map((row) => (
              <ListCard
                key={row.id}
                title={row.reference ?? row.type.replace(/_/g, ' ')}
                subtitle={`${formatDate(row.date)} · ${row.description ?? row.type.replace(/_/g, ' ')}`}
                meta={<span className="font-mono text-sm font-bold">{formatCurrency(row.balance)}</span>}
                fields={[
                  { label: 'Debit', value: row.debit > 0 ? formatCurrency(row.debit) : '—', mono: true, tone: 'text-warning' },
                  { label: 'Credit', value: row.credit > 0 ? formatCurrency(row.credit) : '—', mono: true, tone: 'text-success' },
                  { label: 'Recorded by', value: row.created_by ?? '—' },
                ]}
              />
            ))}
          </CardList>
          {ledgerSupplier && (
            <Pagination
              page={ledger.data?.meta?.current_page ?? ledgerPage}
              lastPage={ledger.data?.meta?.last_page ?? 1}
              total={ledger.data?.meta?.total}
              totalLabel="entries"
              isFetching={ledger.isFetching}
              onPageChange={setLedgerPage}
            />
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={invoiceOpen} onOpenChange={setInvoiceOpen}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle>New supplier invoice</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Supplier</Label>
              <select value={invSupplier} onChange={(e) => setInvSupplier(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Select a supplier</option>
                {(suppliers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Purchase order (optional — loads the purchased items)</Label>
              <select
                value={poId}
                onChange={(e) => { setPoId(e.target.value); setLines([]) }}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">Manual items</option>
                {(purchaseOrders.data?.data ?? []).map((order) => (
                  <option key={order.id} value={order.id}>{order.reference} · {formatCurrency(order.total)}</option>
                ))}
              </select>
            </div>
            {poId && (
              <div className="space-y-2 rounded-xl border border-border bg-surface-sunken p-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Purchased items — click to add</p>
                {purchaseItems.isLoading && <LoadingState rows={2} />}
                {(purchaseItems.data?.data ?? []).map((item) => (
                  <button
                    key={`${item.source_type}-${item.source_id}`}
                    type="button"
                    disabled={item.invoiced}
                    onClick={() => setLines((prev) => [...prev, {
                      description: item.description,
                      product_id: item.product_id ? String(item.product_id) : undefined,
                      product_name: item.product_name ?? undefined,
                      sku: item.sku ?? undefined,
                      source_type: item.source_type,
                      source_id: String(item.source_id),
                      quantity: String(item.quantity),
                      unit_price: String(item.unit_price),
                      tax_rate: '0',
                    }])}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-left text-xs transition-colors hover:border-primary disabled:opacity-40"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{item.product_name ?? item.description}</span>
                      <span className="block font-mono text-[10px] text-muted-foreground">{item.sku ?? '—'} · qty {item.quantity}</span>
                    </span>
                    <span className="shrink-0 font-mono font-bold">{formatCurrency(item.unit_price)}</span>
                  </button>
                ))}
                {(purchaseItems.data?.data ?? []).length === 0 && !purchaseItems.isLoading && (
                  <p className="text-xs text-muted-foreground">No purchased items for this order.</p>
                )}
              </div>
            )}
            <div className="grid grid-cols-3 gap-3">
              <div className="grid gap-1.5"><Label>Supplier invoice no.</Label><Input value={invNumber} onChange={(e) => setInvNumber(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label>Issue date</Label><Input type="date" value={invIssue} onChange={(e) => setInvIssue(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label>Due date</Label><Input type="date" value={invDue} onChange={(e) => setInvDue(e.target.value)} /></div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Lines</Label>
                <Button variant="ghost" size="sm" onClick={() => setLines((prev) => [...prev, { description: '', quantity: '1', unit_price: '', tax_rate: '0' }])}>Add line</Button>
              </div>
              {lines.map((line, index) => (
                <div key={index} className="grid grid-cols-[1fr_70px_100px_70px] gap-2">
                  <div className="min-w-0">
                    <Input placeholder="Description" value={line.description} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, description: e.target.value } : l))} />
                    {line.product_name && (
                      <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">{line.product_name}{line.sku ? ` · ${line.sku}` : ''}</p>
                    )}
                  </div>
                  <Input type="number" min="0" value={line.quantity} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, quantity: e.target.value } : l))} />
                  <Input type="number" min="0" placeholder="Unit price" value={line.unit_price} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, unit_price: e.target.value } : l))} />
                  <Input type="number" min="0" placeholder="Tax %" value={line.tax_rate} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, tax_rate: e.target.value } : l))} />
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInvoiceOpen(false)}>Cancel</Button>
            <Button loading={createInvoice.isPending} disabled={!invSupplier || lines.every((l) => !l.description)} onClick={() => createInvoice.mutate()}>Create draft</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Record supplier payment</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Supplier</Label>
              <select value={paySupplier} onChange={(e) => setPaySupplier(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Select a supplier</option>
                {(suppliers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Amount</Label><Input type="number" min="0.01" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label>Date</Label><Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></div>
            </div>
            <div className="grid gap-1.5">
              <Label>Method</Label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="card">Card</option><option value="wallet">Wallet</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Attach document (optional)</Label>
              <Input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                onChange={(e) => setPayAttachment(e.target.files?.[0] ?? null)}
              />
              {payAttachment && <p className="font-mono text-[10px] text-primary">{payAttachment.name}</p>}
            </div>
            <p className="font-mono text-[10px] text-muted-foreground">Confirming generates one receipt for this payment; allocate it to invoices on the next screen.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPaymentOpen(false)}>Cancel</Button>
            <Button loading={recordPayment.isPending} disabled={!paySupplier || Number(payAmount) <= 0} onClick={() => recordPayment.mutate()}>Record payment</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={noteOpen} onOpenChange={setNoteOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>New credit note</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Supplier</Label>
              <select value={noteSupplier} onChange={(e) => setNoteSupplier(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Select a supplier</option>
                {(suppliers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="grid gap-1.5"><Label>Amount</Label><Input type="number" min="0.01" step="0.01" value={noteAmount} onChange={(e) => setNoteAmount(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label>Reason</Label><Input value={noteReason} onChange={(e) => setNoteReason(e.target.value)} placeholder="e.g. damaged goods" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNoteOpen(false)}>Cancel</Button>
            <Button loading={createNote.isPending} disabled={!noteSupplier || Number(noteAmount) <= 0} onClick={() => createNote.mutate()}>Create draft</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
