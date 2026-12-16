import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Download, Package, Plus, Printer, X } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Pagination } from '@/components/common/pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { storeApi, type StoreEod, type StoreRequisition } from '@/lib/api/endpoints/store'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatNumber, saveBlob } from '@/lib/utils'

type ReceiveLine = { product_id: string; quantity: string; unit_cost: string; batch_number: string }
type RequestLine = { product_id: string; requested_qty: string; branch_id: string }

export function StorePage() {
  const { can } = usePermissions()
  const queryClient = useQueryClient()

  const [stockPage, setStockPage] = useState(1)
  const [receiptPage, setReceiptPage] = useState(1)
  const [requestPage, setRequestPage] = useState(1)
  const [ledgerPage, setLedgerPage] = useState(1)
  const [status, setStatus] = useState('')
  const [receiveOpen, setReceiveOpen] = useState(false)
  const [requestOpen, setRequestOpen] = useState(false)
  const [approveTarget, setApproveTarget] = useState<StoreRequisition | null>(null)
  const [approveLines, setApproveLines] = useState<Record<number, string>>({})

  const [poId, setPoId] = useState('')
  const [receiveLines, setReceiveLines] = useState<ReceiveLine[]>([{ product_id: '', quantity: '', unit_cost: '', batch_number: '' }])
  const [requestLines, setRequestLines] = useState<RequestLine[]>([{ product_id: '', requested_qty: '', branch_id: '' }])

  const overview = useQuery({ queryKey: ['store', 'overview'], queryFn: () => storeApi.overview() })
  const stock = useQuery({
    queryKey: ['store', 'stock', stockPage],
    queryFn: () => storeApi.stock({ page: stockPage, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })
  const receipts = useQuery({
    queryKey: ['store', 'receipts', receiptPage],
    queryFn: () => storeApi.receipts({ page: receiptPage, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })
  const requests = useQuery({
    queryKey: ['store', 'requests', status, requestPage],
    queryFn: () => storeApi.requisitions({ status: status || undefined, page: requestPage, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })
  const ledger = useQuery({
    queryKey: ['store', 'ledger', ledgerPage],
    queryFn: () => storeApi.ledger({ page: ledgerPage, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })
  const eod = useQuery({ queryKey: ['store', 'eod'], queryFn: () => storeApi.eod() })

  const orders = useQuery({ queryKey: ['purchasing', 'orders'], queryFn: () => storeApi.purchaseOrders(), enabled: receiveOpen })
  const products = useQuery({ queryKey: ['products', 'picker'], queryFn: () => storeApi.products(), enabled: receiveOpen || requestOpen })
  const branches = useQuery({ queryKey: ['branches', 'picker'], queryFn: () => storeApi.branches(), enabled: requestOpen })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['store'] })

  const receive = useMutation({
    mutationFn: () => storeApi.receive({
      purchase_order_id: poId ? Number(poId) : undefined,
      items: poId ? undefined : receiveLines.map((line) => ({
        product_id: Number(line.product_id), quantity: Number(line.quantity),
        unit_cost: Number(line.unit_cost), batch_number: line.batch_number || undefined,
      })),
    }),
    onSuccess: () => { toast.success('Goods received into the store'); setReceiveOpen(false); setPoId(''); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not receive goods'),
  })
  const request = useMutation({
    mutationFn: () => storeApi.requestStock({
      items: requestLines.map((line) => ({
        product_id: Number(line.product_id),
        requested_qty: Number(line.requested_qty),
        branch_id: Number(line.branch_id),
      })),
    }),
    onSuccess: () => { toast.success('Stock request submitted'); setRequestOpen(false); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not submit request'),
  })
  const approve = useMutation({
    mutationFn: () => storeApi.approve(approveTarget!.id,
      (approveTarget!.items ?? []).map((item) => ({ item_id: item.id, approved_qty: Number(approveLines[item.id] ?? 0) }))),
    onSuccess: () => { toast.success('Request approved — stock issued'); setApproveTarget(null); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not approve request'),
  })
  const reject = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => storeApi.reject(id, reason),
    onSuccess: () => { toast.success('Request rejected'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not reject request'),
  })

  const print = () => {
    const style = window.document.createElement('style')
    style.id = 'store-print-style'
    style.innerHTML = `@media print { body * { visibility: hidden !important; } .store-print, .store-print * { visibility: visible !important; } .store-print { position: absolute !important; left: 0; top: 0; width: 100%; } @page { margin: 12mm; } }`
    window.document.head.appendChild(style)
    window.print()
    window.setTimeout(() => window.document.getElementById('store-print-style')?.remove(), 1000)
  }

  const exportEod = () => {
    const doc = eod.data?.data
    if (!doc) return
    const lines = [
      doc.business_name ?? 'SalesMgt', doc.business_address ?? '',
      'STORE END OF DAY REPORT', `${doc.branch_name} · ${formatDate(doc.report_date)}`, '',
      ...doc.sections.flatMap((section) => [
        section.title.toUpperCase(),
        ...section.kpis.map((kpi) => `${kpi.label}: ${String(kpi.value)}`),
        ...(section.columns.length ? [section.columns.join(' | ')] : []),
        ...section.rows.map((row) => section.columns.map((column) => String(row[column] ?? '')).join(' | ')),
        '',
      ]),
    ]
    saveBlob(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8;' }), `${doc.reference}.txt`)
  }

  const o = overview.data?.data
  const canManage = can('store.manage')
  const canApprove = can('store.approve')
  const canRequest = can('store.request')

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title="Central Store" description="Receive goods, issue stock to branches, and track every movement.">
        <div className="flex flex-wrap gap-2">
          {canRequest && <Button size="sm" variant="outline" onClick={() => setRequestOpen(true)}><Plus className="h-4 w-4" /> Request stock</Button>}
          {canManage && <Button size="sm" onClick={() => setReceiveOpen(true)}><Package className="h-4 w-4" /> Receive goods</Button>}
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 xl:grid-cols-7">
        <Tile label="SKUs" value={formatNumber(o?.skus ?? 0)} />
        <Tile label="Units" value={formatNumber(o?.units ?? 0)} />
        <Tile label="Stock value" value={formatCurrency(o?.stock_value ?? 0)} tone="text-primary" />
        <Tile label="Low stock" value={formatNumber(o?.low_stock ?? 0)} tone="text-warning" />
        <Tile label="Pending requests" value={formatNumber(o?.pending_requests ?? 0)} tone="text-info" />
        <Tile label="Receipts today" value={formatNumber(o?.receipts_today ?? 0)} />
        <Tile label="Issues today" value={formatNumber(o?.issues_today ?? 0)} />
      </div>

      <Tabs defaultValue="stock">
        <TabsList>
          <TabsTrigger value="stock">Stock</TabsTrigger>
          <TabsTrigger value="receipts">Goods received</TabsTrigger>
          <TabsTrigger value="requests">Requests</TabsTrigger>
          <TabsTrigger value="ledger">Movement ledger</TabsTrigger>
          <TabsTrigger value="eod">Store EOD</TabsTrigger>
        </TabsList>

        <TabsContent value="stock" className="space-y-3">
          {stock.isLoading && <LoadingState rows={4} />}
          {stock.isError && <ErrorState error={stock.error} onRetry={() => stock.refetch()} />}
          {!stock.isLoading && (stock.data?.data ?? []).length === 0 && (
            <EmptyState title="Store is empty" description="Receive goods from an approved purchase order to build stock." />
          )}
          <CardList>
            {(stock.data?.data ?? []).map((row) => (
              <ListCard
                key={row.id}
                title={row.product_name ?? `Product ${row.product_id}`}
                subtitle={`${row.sku ?? '—'}${row.variant_name ? ` · ${row.variant_name}` : ''}`}
                meta={row.is_low ? <Badge variant="warning">Low</Badge> : <Badge variant="success">OK</Badge>}
                fields={[
                  { label: 'Qty', value: formatNumber(row.quantity), mono: true },
                  { label: 'Avg cost', value: formatCurrency(row.avg_cost), mono: true },
                  { label: 'Value', value: formatCurrency(row.value), mono: true },
                ]}
              />
            ))}
          </CardList>
          <Pagination page={stockPage} lastPage={stock.data?.meta?.last_page ?? 1} total={stock.data?.meta?.total} totalLabel="items" isFetching={stock.isFetching} onPageChange={setStockPage} />
        </TabsContent>

        <TabsContent value="receipts" className="space-y-3">
          {receipts.isLoading && <LoadingState rows={3} />}
          <CardList>
            {(receipts.data?.data ?? []).map((row) => (
              <ListCard
                key={row.id}
                title={row.reference}
                subtitle={`${row.supplier_name ?? 'Supplier'} · ${row.purchase_order_reference ?? 'Manual receipt'}`}
                meta={<Badge variant="outline">{formatDate(row.receipt_date)}</Badge>}
                fields={[
                  { label: 'Units', value: formatNumber(row.units), mono: true },
                  { label: 'Value', value: formatCurrency(row.total), mono: true },
                ]}
              />
            ))}
          </CardList>
          <Pagination page={receiptPage} lastPage={receipts.data?.meta?.last_page ?? 1} total={receipts.data?.meta?.total} totalLabel="receipts" isFetching={receipts.isFetching} onPageChange={setReceiptPage} />
        </TabsContent>

        <TabsContent value="requests" className="space-y-3">
          <select value={status} onChange={(e) => { setStatus(e.target.value); setRequestPage(1) }} className="h-9 w-44 rounded-lg border border-input bg-background px-3 text-sm">
            <option value="">All requests</option>
            <option value="pending">Pending</option>
            <option value="issued">Issued</option>
            <option value="partially_issued">Partially issued</option>
            <option value="rejected">Rejected</option>
          </select>
          {requests.isLoading && <LoadingState rows={3} />}
          {!requests.isLoading && (requests.data?.data ?? []).length === 0 && <EmptyState title="No requests" description="Branch stock requests will appear here." />}
          <CardList>
            {(requests.data?.data ?? []).map((row) => (
              <ListCard
                key={row.id}
                title={row.reference}
                subtitle={`${row.branch_name ?? 'Branch'} · ${formatDate(row.created_at ?? '')}`}
                meta={<StatusBadge status={row.status} />}
                fields={[
                  { label: 'Requested', value: formatNumber(row.requested_units), mono: true },
                  { label: 'Issued', value: formatNumber(row.issued_units), mono: true },
                  { label: 'Requested by', value: row.requested_by_name ?? '—' },
                ]}
                actions={row.status === 'pending' && canApprove ? (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => { setApproveTarget(row); setApproveLines(Object.fromEntries((row.items ?? []).map((i) => [i.id, String(i.requested_qty)]))); setRequestPage(requestPage) }}>
                      <Check className="h-3.5 w-3.5" /> Review
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => { const reason = window.prompt('Reason for rejection'); if (reason) reject.mutate({ id: row.id, reason }) }}>
                      <X className="h-3.5 w-3.5" /> Reject
                    </Button>
                  </div>
                ) : undefined}
              />
            ))}
          </CardList>
          <Pagination page={requestPage} lastPage={requests.data?.meta?.last_page ?? 1} total={requests.data?.meta?.total} totalLabel="requests" isFetching={requests.isFetching} onPageChange={setRequestPage} />
        </TabsContent>

        <TabsContent value="ledger" className="space-y-3">
          {ledger.isLoading && <LoadingState rows={3} />}
          <CardList>
            {(ledger.data?.data ?? []).map((row) => (
              <ListCard
                key={row.id}
                title={row.reference ?? row.type.replace(/_/g, ' ')}
                subtitle={`${formatDate(row.date)} · ${row.description ?? row.type.replace(/_/g, ' ')}`}
                meta={<span className="font-mono text-sm font-bold">{formatCurrency(row.balance_after)}</span>}
                fields={[
                  { label: 'Product', value: row.product_name ?? '—' },
                  { label: 'Qty', value: formatNumber(row.quantity), mono: true, tone: row.quantity >= 0 ? 'text-success' : 'text-warning' },
                ]}
              />
            ))}
          </CardList>
          <Pagination page={ledgerPage} lastPage={ledger.data?.meta?.last_page ?? 1} total={ledger.data?.meta?.total} totalLabel="entries" isFetching={ledger.isFetching} onPageChange={setLedgerPage} />
        </TabsContent>

        <TabsContent value="eod" className="space-y-3">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={print} disabled={!eod.data}><Printer className="h-4 w-4" /> Print</Button>
            <Button variant="outline" size="sm" onClick={exportEod} disabled={!eod.data}><Download className="h-4 w-4" /> Export</Button>
          </div>
          {eod.data?.data && <StoreEodDocument doc={eod.data.data} />}
        </TabsContent>
      </Tabs>

      <Dialog open={receiveOpen} onOpenChange={setReceiveOpen}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle>Receive goods into store</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Approved purchase order (optional)</Label>
              <select value={poId} onChange={(e) => setPoId(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Manual receipt</option>
                {(orders.data?.data ?? []).map((order) => <option key={order.id} value={order.id}>{order.reference} · {formatCurrency(order.total)}</option>)}
              </select>
            </div>
            {!poId && receiveLines.map((line, index) => (
              <div key={index} className="grid grid-cols-[1fr_80px_100px_100px] gap-2">
                <select value={line.product_id} onChange={(e) => setReceiveLines((prev) => prev.map((l, i) => i === index ? { ...l, product_id: e.target.value } : l))} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="">Product</option>
                  {(products.data?.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <Input type="number" min="0.01" placeholder="Qty" value={line.quantity} onChange={(e) => setReceiveLines((prev) => prev.map((l, i) => i === index ? { ...l, quantity: e.target.value } : l))} />
                <Input type="number" min="0" placeholder="Cost" value={line.unit_cost} onChange={(e) => setReceiveLines((prev) => prev.map((l, i) => i === index ? { ...l, unit_cost: e.target.value } : l))} />
                <Input placeholder="Batch" value={line.batch_number} onChange={(e) => setReceiveLines((prev) => prev.map((l, i) => i === index ? { ...l, batch_number: e.target.value } : l))} />
              </div>
            ))}
            {!poId && <Button variant="ghost" size="sm" onClick={() => setReceiveLines((prev) => [...prev, { product_id: '', quantity: '', unit_cost: '', batch_number: '' }])}>Add line</Button>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReceiveOpen(false)}>Cancel</Button>
            <Button loading={receive.isPending} disabled={poId ? !poId : receiveLines.some((l) => !l.product_id || Number(l.quantity) <= 0)} onClick={() => receive.mutate()}>Receive goods</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={requestOpen} onOpenChange={setRequestOpen}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle>Request stock from store</DialogTitle></DialogHeader>
          <div className="space-y-2">
            {requestLines.map((line, index) => (
              <div key={index} className="grid grid-cols-[1fr_100px_120px] gap-2">
                <select value={line.product_id} onChange={(e) => setRequestLines((prev) => prev.map((l, i) => i === index ? { ...l, product_id: e.target.value } : l))} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="">Product</option>
                  {(products.data?.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <Input type="number" min="0.01" placeholder="Qty" value={line.requested_qty} onChange={(e) => setRequestLines((prev) => prev.map((l, i) => i === index ? { ...l, requested_qty: e.target.value } : l))} />
                <select value={line.branch_id} onChange={(e) => setRequestLines((prev) => prev.map((l, i) => i === index ? { ...l, branch_id: e.target.value } : l))} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="">Branch</option>
                  {(branches.data?.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            ))}
            <Button variant="ghost" size="sm" onClick={() => setRequestLines((prev) => [...prev, { product_id: '', requested_qty: '', branch_id: '' }])}>Add line</Button>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRequestOpen(false)}>Cancel</Button>
            <Button loading={request.isPending} disabled={requestLines.some((l) => !l.product_id || !l.branch_id || Number(l.requested_qty) <= 0)} onClick={() => request.mutate()}>Submit request</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={approveTarget !== null} onOpenChange={(open) => !open && setApproveTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Approve {approveTarget?.reference}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Set approved quantities. Leave 0 to backorder an item.</p>
          <div className="space-y-2">
            {(approveTarget?.items ?? []).map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-border p-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{item.product_name ?? `Product ${item.product_id}`}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">Requested {formatNumber(item.requested_qty)}</p>
                </div>
                <Input
                  type="number" min="0" max={item.requested_qty} step="0.01"
                  value={approveLines[item.id] ?? ''}
                  onChange={(e) => setApproveLines((prev) => ({ ...prev, [item.id]: e.target.value }))}
                  className="h-9 w-24"
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproveTarget(null)}>Cancel</Button>
            <Button loading={approve.isPending} onClick={() => approve.mutate()}>Approve &amp; issue</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function StoreEodDocument({ doc }: { doc: StoreEod }) {
  return (
    <Card className="store-print mx-auto max-w-4xl p-6">
      <header className="border-b-2 border-primary/30 pb-3 text-center">
        <p className="font-mono text-lg font-black uppercase">{doc.business_name ?? 'SalesMgt'}</p>
        {doc.business_address && <p className="text-xs text-muted-foreground">{doc.business_address}</p>}
        <p className="mt-2 font-mono text-sm font-bold uppercase tracking-widest text-primary">{doc.document_name}</p>
        <p className="font-mono text-xs text-muted-foreground">{doc.branch_name} · {formatDate(doc.report_date)}</p>
      </header>
      <div className="mt-4 space-y-4">
        {doc.sections.map((section, index) => (
          <section key={index} className="space-y-2">
            <h2 className="border-l-2 border-primary pl-2 text-sm font-bold uppercase tracking-wider">{section.title}</h2>
            {section.kpis.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {section.kpis.map((kpi, i) => (
                  <div key={i} className="rounded-xl border border-border bg-surface-elevated p-2.5">
                    <p className="font-mono text-[9px] uppercase text-muted-foreground">{kpi.label}</p>
                    <p className={cn('mt-0.5 font-mono text-sm font-bold')}>{String(kpi.value)}</p>
                  </div>
                ))}
              </div>
            )}
            {section.columns.length > 0 && (
              <CardList className="gap-2">
                {section.rows.length === 0 ? <p className="text-xs text-muted-foreground">No records</p> : section.rows.map((row, i) => (
                  <ListCard
                    key={i}
                    title={String(row[section.columns[0]] ?? '—')}
                    subtitle={section.columns[1] ? String(row[section.columns[1]] ?? '') : undefined}
                    fields={section.columns.slice(2).map((column) => ({ label: column, value: String(row[column] ?? '—') }))}
                  />
                ))}
              </CardList>
            )}
          </section>
        ))}
      </div>
    </Card>
  )
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}
