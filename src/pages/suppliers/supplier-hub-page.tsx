import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ArrowUpRight,
  Ban,
  Calendar,
  CheckCircle2,
  Clock3,
  Copy,
  Eye,
  FilePlus2,
  FileText,
  ImageIcon,
  Landmark,
  Package,
  Plus,
  Printer,
  Receipt,
  Search,
  Store,
  Wallet,
  X,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { CardActions, type CardAction } from '@/components/common/card-actions'
import { LIST_PAGE_SIZE } from '@/components/common/card-list'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { Pagination } from '@/components/common/pagination'
import { StatusBadge } from '@/components/common/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { BarChart, ChartCard, LineChart, PieChart, type ChartDatum } from '@/components/charts/charts'
import {
  suppliersApi,
  type Supplier,
  type SupplierInput,
  type SupplierPaymentRecord,
  type SupplierPurchase,
} from '@/lib/api/endpoints/suppliers'
import { purchasingApi, type PurchaseOrder } from '@/lib/api/endpoints/purchasing'
import type { ApiEnvelope } from '@/lib/api/types'
import { inventoryApi, type ExpiryBatch } from '@/lib/api/endpoints/inventory'
import { supplierPayableApi, type SupplierInvoice } from '@/lib/api/endpoints/supplier-payables'
import { productsApi } from '@/lib/api/endpoints/products'
import { productUnitsApi } from '@/lib/api/endpoints/product-units'
import { useAppStore } from '@/stores/app'
import {
  downloadAccountingImage,
  downloadAccountingPdf,
  purchaseOrderLines,
} from '@/features/accounting/accounting-document'
import { debounce, triggerDownload } from '@/lib/utils'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

const DEFAULT_FROM = new Date(Date.now() - 15552000000).toISOString().slice(0, 7)
const DEFAULT_TO = new Date().toISOString().slice(0, 7)

type Drawer =
  | { kind: 'supplier-payments'; supplier: Supplier }
  | { kind: 'supplier-ledger'; supplier: Supplier }
  | { kind: 'supplier-pos'; supplier: Supplier }
  | { kind: 'po-detail'; order: PurchaseOrder }
  | { kind: 'po-payments'; order: PurchaseOrder }
  | { kind: 'po-ledger'; order: PurchaseOrder }
  | null

export function SupplierHubPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { can, canAny } = usePermissions()
  const branches = useAppStore((s) => s.branches)
  const defaultBranchId = useAppStore((s) => s.context?.branch?.id)
  const canCreateSupplier = canAny('suppliers.create', 'purchases.create')
  const canCreateInvoice = can('purchases.create')
  const canToggle = canAny('suppliers.toggle', 'purchases.create')

  const [tab, setTab] = useState('suppliers')
  const [from, setFrom] = useState(DEFAULT_FROM)
  const [to, setTo] = useState(DEFAULT_TO)
  const [supplierSearch, setSupplierSearch] = useState('')
  const [poSearch, setPoSearch] = useState('')
  const [poStatus, setPoStatus] = useState('all')
  const [paymentStatus, setPaymentStatus] = useState('all')
  const [supplierPage, setSupplierPage] = useState(1)
  const [poPage, setPoPage] = useState(1)
  const [batchPage, setBatchPage] = useState(1)
  const [payablePage, setPayablePage] = useState(1)
  const [payableStatus, setPayableStatus] = useState('all')
  const [payableSupplier, setPayableSupplier] = useState('all')
  const [batchSearch, setBatchSearch] = useState('')
  const [batchFrom, setBatchFrom] = useState('')
  const [batchTo, setBatchTo] = useState('')
  const [supplierFilter, setSupplierFilter] = useState('all')
  const batchSearchDebounced = useRef(debounce((value: string) => {
    setBatchPage(1)
    setBatchSearch(value)
  }, 300))
  const [createOpen, setCreateOpen] = useState(false)
  const [poDialogOpen, setPoDialogOpen] = useState(false)
  const [poSupplier, setPoSupplier] = useState('')
  const [poBranch, setPoBranch] = useState('')
  const [poExpected, setPoExpected] = useState('')
  const [poNotes, setPoNotes] = useState('')
  const [poLines, setPoLines] = useState<Array<{ key: number; productId: string; unitId: string; quantity: string; unitCost: string; expiryDate: string; freshnessDate: string }>>([
    { key: 1, productId: '', unitId: '', quantity: '1', unitCost: '', expiryDate: '', freshnessDate: '' },
  ])
  const [poEvidences, setPoEvidences] = useState<File[]>([])
  const [poDestination, setPoDestination] = useState<'direct' | 'store'>('direct')
  const [poMode, setPoMode] = useState<'manual' | 'import'>('manual')
  const [poImportFile, setPoImportFile] = useState<File | null>(null)
  const [poImportResult, setPoImportResult] = useState<{ imported: number; failed: number; errors: string[] } | null>(null)
  const [drawer, setDrawer] = useState<Drawer>(null)
  const [invoicePo, setInvoicePo] = useState<PurchaseOrder | null>(null)
  const [invoiceSupplier, setInvoiceSupplier] = useState('')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [invoiceDueDate, setInvoiceDueDate] = useState('')
  const [invoiceNotes, setInvoiceNotes] = useState('')
  const [form, setForm] = useState<SupplierInput>({ name: '', contact_name: '', phone: '', email: '', address: '', description: '' })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] })

  const dateParams = { from: `${from}-01`, to: `${to}-28` }
  const dashboard = useQuery({
    queryKey: ['supplier-hub', 'dashboard', from, to],
    queryFn: () => suppliersApi.dashboard(dateParams),
  })
  const suppliers = useQuery({
    queryKey: ['supplier-hub', 'suppliers', supplierPage, supplierSearch, supplierFilter, from, to],
    queryFn: () => suppliersApi.list({
      page: supplierPage,
      per_page: 15,
      search: supplierSearch || undefined,
      filter: supplierFilter === 'all' ? undefined : supplierFilter as 'active' | 'new' | 'balance' | 'clear',
      ...dateParams,
    }),
    placeholderData: (prev) => prev,
  })
  const orders = useQuery({
    queryKey: ['supplier-hub', 'orders', poPage, poStatus, paymentStatus, poSearch, from, to],
    queryFn: () => purchasingApi.orders({
      page: poPage,
      per_page: 15,
      status: poStatus === 'all' ? undefined : poStatus,
      payment_status: paymentStatus === 'all' ? undefined : paymentStatus as 'paid' | 'unpaid',
      search: poSearch || undefined,
      ...dateParams,
    }),
    placeholderData: (prev) => prev,
  })
  const poBatches = useQuery({
    queryKey: ['supplier-hub', 'po-batches', batchPage, batchSearch, batchFrom, batchTo],
    queryFn: () => inventoryApi.batches({
      page: batchPage,
      per_page: LIST_PAGE_SIZE,
      search: batchSearch || undefined,
      date_from: batchFrom || undefined,
      date_to: batchTo || undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const payables = useQuery({
    queryKey: ['supplier-hub', 'payables', payablePage, payableStatus, payableSupplier, from, to],
    queryFn: () => supplierPayableApi.invoices({
      page: payablePage,
      per_page: LIST_PAGE_SIZE,
      status: payableStatus === 'all' ? undefined : payableStatus,
      supplier_id: payableSupplier === 'all' ? undefined : Number(payableSupplier),
      ...dateParams,
    }),
    placeholderData: (prev) => prev,
  })

  const drawerData = useQuery<unknown>({
    queryKey: ['supplier-hub', 'drawer', drawer?.kind, drawer && 'supplier' in drawer ? drawer.supplier.id : drawer && 'order' in drawer ? drawer.order.id : null],
    enabled: drawer !== null,
    queryFn: async (): Promise<unknown> => {
      if (!drawer) return null
      if (drawer.kind === 'supplier-payments') return suppliersApi.payments(drawer.supplier.id)
      if (drawer.kind === 'supplier-ledger') return suppliersApi.ledger(drawer.supplier.id)
      if (drawer.kind === 'supplier-pos') return suppliersApi.purchases(drawer.supplier.id)
      if (drawer.kind === 'po-detail') return purchasingApi.order(drawer.order.id)
      if (drawer.kind === 'po-payments') return purchasingApi.poPayments(drawer.order.id)
      if (drawer.kind === 'po-ledger') return purchasingApi.poLedger(drawer.order.id)
      return null
    },
  })

  const products = useQuery({
    queryKey: ['supplier-hub', 'products'],
    queryFn: () => productsApi.list({ per_page: 100 }),
  })
  const supplierPicker = useQuery({
    queryKey: ['supplier-hub', 'supplier-picker'],
    queryFn: () => suppliersApi.list({ per_page: 100 }),
    enabled: invoicePo !== null || tab === 'payables',
  })

  const generateInvoice = useMutation({
    mutationFn: () => supplierPayableApi.createInvoice({
      supplier_id: Number(invoiceSupplier),
      purchase_order_id: invoicePo!.id,
      source: 'purchase_order',
      source_reference: invoicePo!.reference,
      invoice_number: invoiceNumber || undefined,
      due_date: invoiceDueDate || undefined,
      notes: invoiceNotes || undefined,
    }),
    onSuccess: (res) => {
      toast.success(`Supplier invoice ${res.data.reference} generated as draft.`)
      setInvoicePo(null); setInvoiceNumber(''); setInvoiceDueDate(''); setInvoiceNotes('')
      void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-payables'] })
      navigate(`/suppliers/invoices/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not generate supplier invoice'),
  })

  const createPo = useMutation({
    mutationFn: () => purchasingApi.createOrder({
      supplier_id: poSupplier ? Number(poSupplier) : undefined,
      branch_id: Number(poBranch || defaultBranchId),
      expected_at: poExpected || undefined,
      notes: poNotes || undefined,
      destination: poDestination,
      items: poLines.filter((line) => line.productId).map((line) => ({
        product_id: Number(line.productId),
        product_unit_id: line.unitId ? Number(line.unitId) : undefined,
        quantity: Number(line.quantity) || 1,
        unit_cost: line.unitCost ? Number(line.unitCost) : undefined,
        expiry_date: line.expiryDate || undefined,
        freshness_date: line.freshnessDate || undefined,
      })),
      evidences: poEvidences.length > 0 ? poEvidences : undefined,
    }),
    onSuccess: () => {
      toast.success('Purchase order created')
      setPoDialogOpen(false)
      setPoSupplier(''); setPoExpected(''); setPoNotes(''); setPoEvidences([]); setPoDestination('direct')
      setPoLines([{ key: 1, productId: '', unitId: '', quantity: '1', unitCost: '', expiryDate: '', freshnessDate: '' }])
      reload()
    },
    onError: (error) => toast.error('Could not create purchase order', {
      description: error instanceof ApiError ? error.message : undefined,
    }),
  })

  const importPo = useMutation({
    mutationFn: () => purchasingApi.importOrders(poImportFile!, poBranch ? Number(poBranch) : undefined),
    onSuccess: (response) => {
      setPoImportResult(response.data)
      toast.success(`Imported ${response.data.imported} order(s)`)
      reload()
    },
    onError: (error) => toast.error('Could not import orders', {
      description: error instanceof ApiError ? error.message : undefined,
    }),
  })

  const createSupplier = useMutation({
    mutationFn: () => suppliersApi.create(form),
    onSuccess: () => { toast.success('Supplier created'); setCreateOpen(false); setForm({ name: '', contact_name: '', phone: '', email: '', address: '', description: '' }); reload() },
    onError: (error) => toast.error('Could not create supplier', { description: error instanceof ApiError ? error.message : undefined }),
  })
  const toggleSupplier = useMutation({
    mutationFn: (id: number) => suppliersApi.toggle(id),
    onSuccess: (response) => { toast.success(response.data.is_active ? 'Supplier enabled' : 'Supplier disabled'); reload() },
    onError: (error) => toast.error('Could not update supplier', { description: error instanceof ApiError ? error.message : undefined }),
  })

  const data = dashboard.data?.data
  const pieData: ChartDatum[] = (data?.spend_share ?? []).map((item) => ({ label: item.label, value: item.value }))
  const barData: ChartDatum[] = (data?.monthly_spend ?? []).map((item) => ({ label: item.month, value: item.spend }))
  const lineData: ChartDatum[] = (data?.payables_trend ?? []).map((item) => ({ label: item.month, value: item.amount }))

  const printPo = () => {
    const style = document.createElement('style')
    style.id = 'po-hub-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .po-hub-print, .po-hub-print * { visibility: visible !important; }
        .po-hub-print { position: absolute !important; left: 0; top: 0; width: 100%; }
        @page { margin: 12mm; }
      }
    `
    document.head.appendChild(style)
    window.print()
    window.setTimeout(() => document.getElementById('po-hub-print-style')?.remove(), 1000)
  }
  const exportPoImage = async (po: PurchaseOrder) => {
    try {
      await downloadAccountingImage(purchaseOrderLines(po), `purchase-order-${po.reference}`)
      toast.success('PO image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }

  const exportBatchList = async (format: 'csv' | 'pdf' | 'image') => {
    try {
      const res = await inventoryApi.batches({
        per_page: 500,
        search: batchSearch || undefined,
        date_from: batchFrom || undefined,
        date_to: batchTo || undefined,
      })
      const rows = res.data
      const lines = [
        'PO BATCH LIST',
        `Batch No: ${batchSearch || 'all'} · Stocked: ${batchFrom || 'any'} to ${batchTo || 'any'}`,
        `Batches: ${rows.length}`,
        '',
        'BATCH NO,PO REF,PRODUCT,SKU,SUPPLIER,VAULT,BRANCH,QTY,UNIT COST,VALUE,STOCKED ON,EXPIRY,FRESHNESS,STATUS',
        ...rows.map((row) => [
          row.batch_number ?? '',
          row.po_reference ?? '',
          row.product_name,
          row.sku,
          row.supplier_name ?? '',
          row.vault_label ?? row.vault,
          row.branch_name ?? '',
          row.quantity_available,
          row.cost_price,
          row.value,
          row.stocked_at ?? '',
          row.expiry_date ?? '',
          row.freshness_expiry_date ?? '',
          row.bucket,
        ].map((cell) => {
          const text = String(cell ?? '')
          return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
        }).join(',')),
      ]
      if (format === 'csv') {
        triggerDownload(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), 'po-batch-list.csv')
        toast.success('PO batch list exported as CSV')
      } else if (format === 'pdf') {
        downloadAccountingPdf(lines, 'po-batch-list')
        toast.success('PO batch list exported as PDF')
      } else {
        await downloadAccountingImage(lines, 'po-batch-list')
        toast.success('PO batch list exported as image')
      }
    } catch {
      toast.error('Could not export PO batch list')
    }
  }

  const drawerTitle = (() => {
    if (!drawer) return ''
    switch (drawer.kind) {
      case 'supplier-payments': return `Payments · ${drawer.supplier.name}`
      case 'supplier-ledger': return `Ledger · ${drawer.supplier.name}`
      case 'supplier-pos': return `Purchase orders · ${drawer.supplier.name}`
      case 'po-detail': return `PO ${drawer.order.reference}`
      case 'po-payments': return `Payments · ${drawer.order.reference}`
      case 'po-ledger': return `Ledger · ${drawer.order.reference}`
    }
  })()

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader title="Suppliers & Purchase Orders" description="Spend, payables and supplier performance in one place.">
        <div className="flex flex-wrap items-center gap-2">
          {canCreateSupplier && (
            <Button variant="outline" size="sm" onClick={() => { setPoSupplier(''); setPoDialogOpen(true) }}>
              <Plus className="h-4 w-4" /> New PO
            </Button>
          )}
          {canCreateSupplier && (
            <Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> New supplier</Button>
          )}
        </div>
      </PageHeader>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface-elevated p-3">
        <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">From</Label><Input type="month" value={from} onChange={(event) => setFrom(event.target.value)} className="h-9 w-40" /></div>
        <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">To</Label><Input type="month" value={to} onChange={(event) => setTo(event.target.value)} className="h-9 w-40" /></div>
      </div>

      {dashboard.isLoading && <LoadingState rows={5} />}
      {dashboard.isError && <ErrorState error={dashboard.error} onRetry={() => dashboard.refetch()} />}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <StatCard icon={Store} label="Total suppliers" value={formatNumber(data.stats.total_suppliers)} />
            <StatCard icon={CheckCircle2} label="Active suppliers" value={formatNumber(data.stats.active_suppliers)} />
            <StatCard icon={Package} label="Total POs" value={formatNumber(data.stats.total_po)} />
            <StatCard icon={Clock3} label="Pending PO" value={formatNumber(data.stats.pending_po)} />
            <StatCard icon={Wallet} label="Total payable" value={formatCurrency(data.stats.total_payable)} />
            <StatCard icon={Landmark} label="Total spend" value={formatCurrency(data.stats.total_spend)} />
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            <ChartCard title="Spend share" subtitle="By supplier">
              <PieChart data={pieData} />
            </ChartCard>
            <ChartCard title="Monthly purchase spend" subtitle={`${from} to ${to}`}>
              <BarChart data={barData} formatValue={formatCurrency} />
            </ChartCard>
            <ChartCard title="Outstanding payables trend" subtitle="Month-end view">
              <LineChart points={lineData} formatValue={formatCurrency} labelFormatter={(label) => label} />
            </ChartCard>
          </div>

          <Card>
            <CardContent className="px-0 pt-4">
              <h3 className="px-4 pb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Supplier performance</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Supplier</TableHead><TableHead>Status</TableHead>
                    <TableHead className="text-right">POs</TableHead><TableHead className="text-right">Spend</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.performance.slice(0, 10).map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell><Badge variant={row.is_active ? 'success' : 'outline'}>{row.is_active ? 'Active' : 'Disabled'}</Badge></TableCell>
                      <TableCell className="text-right font-mono">{row.po_count}</TableCell>
                      <TableCell className="text-right font-mono">{formatCurrency(row.spend)}</TableCell>
                      <TableCell className="text-right font-mono">{formatCurrency(row.outstanding)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="suppliers">Suppliers</TabsTrigger>
          <TabsTrigger value="orders">Purchase Orders</TabsTrigger>
          <TabsTrigger value="batches">PO Batch List</TabsTrigger>
          <TabsTrigger value="payables">Payable List</TabsTrigger>
        </TabsList>

        <TabsContent value="suppliers" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-52">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={supplierSearch} onChange={(event) => { setSupplierPage(1); setSupplierSearch(event.target.value) }} placeholder="Search suppliers" className="pl-9" />
            </div>
            <Select value={supplierFilter} onValueChange={(value) => { setSupplierPage(1); setSupplierFilter(value) }}>
              <SelectTrigger className="h-9 w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="active">With orders</SelectItem>
                <SelectItem value="new">New</SelectItem>
                <SelectItem value="balance">With balance</SelectItem>
                <SelectItem value="clear">Cleared</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {suppliers.isLoading && <LoadingState rows={4} />}
          {suppliers.isError && <ErrorState error={suppliers.error} onRetry={() => suppliers.refetch()} />}
          {!suppliers.isLoading && (suppliers.data?.data ?? []).length === 0 && (
            <EmptyState title="No suppliers" description="Add your first supplier to start tracking spend." icon={<Store className="h-6 w-6" />} />
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            {(suppliers.data?.data ?? []).map((supplier) => (
              <Card key={supplier.id}>
                <CardContent className="space-y-3 pt-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-foreground">{supplier.name}</p>
                      <p className="text-xs text-muted-foreground">{supplier.contact_name ?? '—'} · {supplier.phone ?? 'No phone'}</p>
                      {supplier.description && (
                        <p className="mt-1 line-clamp-2 text-xs text-foreground/80">{supplier.description}</p>
                      )}
                    </div>
                    <Badge variant={supplier.is_active ? 'success' : 'outline'}>{supplier.is_active ? 'Active' : 'Disabled'}</Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                    <div><p className="text-[9px] uppercase text-muted-foreground">Spend</p><p className="font-bold">{formatCurrency(supplier.total_purchases)}</p></div>
                    <div><p className="text-[9px] uppercase text-muted-foreground">POs</p><p className="font-bold">{supplier.orders_count ?? 0}</p></div>
                    <div>
                      <p className="text-[9px] uppercase text-muted-foreground">Payable</p>
                      <p className={cn('font-bold', Number(supplier.outstanding_balance) > 0 && 'text-warning')}>
                        {formatCurrency(supplier.outstanding_balance)}
                      </p>
                    </div>
                  </div>
                  <CardActions actions={[
                    { label: 'Profile', icon: <ArrowUpRight className="h-3.5 w-3.5" />, onClick: () => navigate(`/suppliers/${supplier.id}`) },
                    {
                      label: 'New PO', icon: <Plus className="h-3.5 w-3.5" />,
                      onClick: () => { setPoSupplier(String(supplier.id)); setPoDialogOpen(true) },
                    },
                    {
                      label: 'Payables', icon: <Wallet className="h-3.5 w-3.5" />,
                      onClick: () => navigate(`/suppliers/payables?supplier_id=${supplier.id}`),
                    },
                    { label: 'POs', icon: <Package className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'supplier-pos', supplier }) },
                    { label: 'Payments', icon: <Receipt className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'supplier-payments', supplier }) },
                    { label: 'Ledger', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'supplier-ledger', supplier }) },
                    ...(canToggle ? [{
                      label: supplier.is_active ? 'Disable' : 'Enable',
                      icon: supplier.is_active ? <Ban className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />,
                      loading: toggleSupplier.isPending,
                      onClick: () => toggleSupplier.mutate(supplier.id),
                    }] : []),
                  ] satisfies CardAction[]} />
                </CardContent>
              </Card>
            ))}
          </div>
          <Pagination page={supplierPage} lastPage={suppliers.data?.meta?.last_page ?? 1} total={suppliers.data?.meta?.total} totalLabel="suppliers" isFetching={suppliers.isFetching} onPageChange={setSupplierPage} />
        </TabsContent>

        <TabsContent value="orders" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-52">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={poSearch} onChange={(event) => { setPoPage(1); setPoSearch(event.target.value) }} placeholder="Search POs" className="pl-9" />
            </div>
            <Select value={poStatus} onValueChange={(value) => { setPoPage(1); setPoStatus(value) }}>
              <SelectTrigger className="h-9 w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="pending_approval">Pending approval</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
                <SelectItem value="awaiting_store">Awaiting store</SelectItem>
                <SelectItem value="store_received">Store received</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
            <Select value={paymentStatus} onValueChange={(value) => { setPoPage(1); setPaymentStatus(value) }}>
              <SelectTrigger className="h-9 w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any payment</SelectItem>
                <SelectItem value="paid">Paid</SelectItem>
                <SelectItem value="unpaid">Not paid</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {orders.isLoading && <LoadingState rows={4} />}
          {orders.isError && <ErrorState error={orders.error} onRetry={() => orders.refetch()} />}
          {!orders.isLoading && (orders.data?.data ?? []).length === 0 && (
            <EmptyState title="No purchase orders" description="Adjust filters or raise a new order." icon={<Package className="h-6 w-6" />} />
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            {(orders.data?.data ?? []).map((order) => (
              <Card key={order.id}>
                <CardContent className="space-y-3 pt-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono font-semibold text-foreground">{order.reference}</p>
                      <p className="text-xs text-muted-foreground">{order.supplier_name ?? 'No supplier'} · {order.branch_name}</p>
                    </div>
                    <StatusBadge status={order.status} />
                  </div>
                  <div className="flex items-center justify-between font-mono text-xs">
                    <span className="text-muted-foreground">{formatDate(order.created_at)}</span>
                    <span className="font-bold text-foreground">{formatCurrency(order.total)}</span>
                  </div>
                  <CardActions actions={[
                    { label: 'Items & details', icon: <Eye className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'po-detail', order }) },
                    ...(canCreateInvoice ? [{
                      label: 'Generate invoice', icon: <FilePlus2 className="h-3.5 w-3.5" />,
                      onClick: () => {
                        setInvoicePo(order)
                        setInvoiceSupplier(order.supplier_id ? String(order.supplier_id) : '')
                        setInvoiceNumber(''); setInvoiceDueDate(''); setInvoiceNotes('')
                      },
                    }] : []),
                    { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => printPo() },
                    {
                      label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />,
                      onClick: () => downloadAccountingPdf(purchaseOrderLines(order), `purchase-order-${order.reference}`),
                    },
                    { label: 'Image', icon: <ImageIcon className="h-3.5 w-3.5" />, onClick: () => void exportPoImage(order) },
                    { label: 'Payments', icon: <Receipt className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'po-payments', order }) },
                    { label: 'Ledger', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'po-ledger', order }) },
                  ] satisfies CardAction[]} />
                </CardContent>
              </Card>
            ))}
          </div>
          <Pagination page={poPage} lastPage={orders.data?.meta?.last_page ?? 1} total={orders.data?.meta?.total} totalLabel="orders" isFetching={orders.isFetching} onPageChange={setPoPage} />
        </TabsContent>

        <TabsContent value="batches" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                defaultValue={batchSearch}
                onChange={(event) => batchSearchDebounced.current(event.target.value)}
                placeholder="Filter by Batch No or PO reference…"
                className="pl-9"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              <Input
                type="date"
                aria-label="Stocked from"
                value={batchFrom}
                onChange={(event) => { setBatchPage(1); setBatchFrom(event.target.value) }}
                className="w-40"
              />
              <span className="text-xs text-muted-foreground">to</span>
              <Input
                type="date"
                aria-label="Stocked to"
                value={batchTo}
                onChange={(event) => { setBatchPage(1); setBatchTo(event.target.value) }}
                className="w-40"
              />
            </div>
            {(batchSearch || batchFrom || batchTo) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setBatchPage(1); setBatchSearch(''); setBatchFrom(''); setBatchTo('')
                }}
              >
                <X className="h-3.5 w-3.5" /> Clear
              </Button>
            )}
            <CardActions
              actions={[
                { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => window.print() },
                { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => void exportBatchList('pdf') },
                { label: 'Image', icon: <ImageIcon className="h-3.5 w-3.5" />, onClick: () => void exportBatchList('image') },
                { label: 'CSV', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => void exportBatchList('csv') },
              ]}
            />
          </div>

          {poBatches.isLoading && <LoadingState rows={4} />}
          {poBatches.isError && <ErrorState error={poBatches.error} onRetry={() => poBatches.refetch()} />}
          {!poBatches.isLoading && (poBatches.data?.data ?? []).length === 0 && (
            <EmptyState title="No PO batches" description="Adjust the Batch No or date filter." icon={<Package className="h-6 w-6" />} />
          )}
          <div className="space-y-2.5">
            {(poBatches.data?.data ?? []).map((row) => (
              <PoBatchCard
                key={row.id}
                row={row}
                onCopy={() => {
                  void navigator.clipboard?.writeText(row.batch_number ?? row.sku ?? '')
                  toast.success('Batch reference copied')
                }}
              />
            ))}
          </div>
          <Pagination
            page={poBatches.data?.meta.current_page ?? batchPage}
            lastPage={poBatches.data?.meta.last_page ?? 1}
            total={poBatches.data?.meta.total}
            totalLabel="batches"
            isFetching={poBatches.isFetching}
            onPageChange={setBatchPage}
          />
        </TabsContent>

        <TabsContent value="payables" className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
            <StatCard icon={Wallet} label="Total payable" value={formatCurrency(data?.stats.total_payable ?? 0)} />
            <StatCard icon={FileText} label="Invoices" value={formatNumber(payables.data?.meta.total ?? 0)} />
            <StatCard icon={Landmark} label="Period" value={`${from} → ${to}`} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select value={payableSupplier} onValueChange={(value) => { setPayablePage(1); setPayableSupplier(value) }}>
              <SelectTrigger className="h-9 w-52"><SelectValue placeholder="All suppliers" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All suppliers</SelectItem>
                {(supplierPicker.data?.data ?? suppliers.data?.data ?? []).map((supplier) => (
                  <SelectItem key={supplier.id} value={String(supplier.id)}>{supplier.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={payableStatus} onValueChange={(value) => { setPayablePage(1); setPayableStatus(value) }}>
              <SelectTrigger className="h-9 w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="submitted">Submitted</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="partially_paid">Part paid</SelectItem>
                <SelectItem value="paid">Paid</SelectItem>
                <SelectItem value="overdue">Overdue</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {payables.isLoading && <LoadingState rows={4} />}
          {payables.isError && <ErrorState error={payables.error} onRetry={() => payables.refetch()} />}
          {!payables.isLoading && (payables.data?.data ?? []).length === 0 && (
            <EmptyState title="No payables" description="No supplier invoices match the current filters." icon={<Wallet className="h-6 w-6" />} />
          )}
          <div className="space-y-2.5">
            {(payables.data?.data ?? []).map((invoice) => (
              <PayableCard
                key={invoice.id}
                invoice={invoice}
                onView={() => navigate(`/suppliers/invoices/${invoice.id}`)}
                onRecordPayment={() => navigate(`/suppliers/payables?supplier_id=${invoice.supplier_id}`)}
              />
            ))}
          </div>
          <Pagination
            page={payables.data?.meta.current_page ?? payablePage}
            lastPage={payables.data?.meta.last_page ?? 1}
            total={payables.data?.meta.total}
            totalLabel="supplier invoices"
            isFetching={payables.isFetching}
            onPageChange={setPayablePage}
          />
        </TabsContent>
      </Tabs>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>New supplier</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label>Name</Label><Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Contact</Label><Input value={form.contact_name ?? ''} onChange={(event) => setForm({ ...form, contact_name: event.target.value })} /></div>
              <div className="grid gap-1.5"><Label>Phone</Label><Input value={form.phone ?? ''} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></div>
            </div>
            <div className="grid gap-1.5"><Label>Email</Label><Input type="email" value={form.email ?? ''} onChange={(event) => setForm({ ...form, email: event.target.value })} /></div>
            <div className="grid gap-1.5"><Label>Address</Label><Input value={form.address ?? ''} onChange={(event) => setForm({ ...form, address: event.target.value })} /></div>
            <div className="grid gap-1.5">
              <Label>Description</Label>
              <textarea
                value={form.description ?? ''}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                placeholder="What this supplier provides, product categories, notes…"
                rows={3}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button loading={createSupplier.isPending} disabled={!form.name} onClick={() => createSupplier.mutate()}>Create supplier</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={poDialogOpen} onOpenChange={setPoDialogOpen}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New purchase order</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-lg bg-surface-sunken p-1">
            <button
              type="button"
              onClick={() => setPoMode('manual')}
              className={cn(
                'flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                poMode === 'manual' ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Manual entry
            </button>
            <button
              type="button"
              onClick={() => setPoMode('import')}
              className={cn(
                'flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                poMode === 'import' ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Import CSV / Excel
            </button>
          </div>
          {poMode === 'manual' && (
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Supplier</Label>
                <select
                  value={poSupplier}
                  onChange={(event) => setPoSupplier(event.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">No supplier</option>
                  {(suppliers.data?.data ?? []).map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1.5">
                <Label>Branch</Label>
                <select
                  value={poBranch || String(defaultBranchId ?? '')}
                  onChange={(event) => setPoBranch(event.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">Select branch</option>
                  {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                </select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>Expected date</Label>
              <Input type="date" value={poExpected} onChange={(event) => setPoExpected(event.target.value)} />
            </div>

            <div className="grid gap-2">
              <Label>Where should the items land?</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPoDestination('direct')}
                  className={cn(
                    'rounded-xl border p-3 text-left text-sm transition-colors',
                    poDestination === 'direct' ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-accent',
                  )}
                >
                  <strong className="block">Update product qty now</strong>
                  <span className="text-xs text-muted-foreground">Stock lands directly in the selected branch on approval.</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPoDestination('store')}
                  className={cn(
                    'rounded-xl border p-3 text-left text-sm transition-colors',
                    poDestination === 'store' ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-accent',
                  )}
                >
                  <strong className="block">Move to Store</strong>
                  <span className="text-xs text-muted-foreground">Central store staff must accept the PO before stock updates.</span>
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Items</Label>
                <Button variant="ghost" size="sm" onClick={() => setPoLines((prev) => [
                  ...prev,
                  { key: Date.now(), productId: '', unitId: '', quantity: '1', unitCost: '', expiryDate: '', freshnessDate: '' },
                ])}><Plus className="h-3.5 w-3.5" /> Add line</Button>
              </div>
              <p className="font-mono text-[10px] text-muted-foreground">
                Batch No is auto-generated for each PO item (BAT-YYYYMMDD-####) and carried into its vault stock.
              </p>
              <div className="hidden grid-cols-[1.1fr_110px_65px_85px_120px_120px] gap-2 px-1 font-mono text-[9px] uppercase tracking-wider text-muted-foreground md:grid">
                <span>Product</span><span>Unit</span><span>Qty</span><span>Cost</span><span>Expiry date</span><span>Freshness date</span>
              </div>
              {poLines.map((line, index) => (
                <div key={line.key} className="grid gap-2 md:grid-cols-[1.1fr_110px_65px_85px_120px_120px]">
                  <select
                    value={line.productId}
                    onChange={(event) => setPoLines((prev) => prev.map((item) =>
                      item.key === line.key ? { ...item, productId: event.target.value, unitId: '' } : item))}
                    className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="">Select product</option>
                    {(products.data?.data ?? []).map((product) => (
                      <option key={product.id} value={product.id}>{product.name}</option>
                    ))}
                  </select>
                  <PoLineUnits
                    productId={line.productId}
                    value={line.unitId}
                    onChange={(unitId) => setPoLines((prev) => prev.map((item) =>
                      item.key === line.key ? { ...item, unitId } : item))}
                  />
                  <Input
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={line.quantity}
                    placeholder="Qty"
                    onChange={(event) => setPoLines((prev) => prev.map((item) =>
                      item.key === line.key ? { ...item, quantity: event.target.value } : item))}
                  />
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.unitCost}
                    placeholder="Unit cost"
                    onChange={(event) => setPoLines((prev) => prev.map((item) =>
                      item.key === line.key ? { ...item, unitCost: event.target.value } : item))}
                  />
                  <Input
                    type="date"
                    value={line.expiryDate}
                    title="Expiry date"
                    onChange={(event) => setPoLines((prev) => prev.map((item) =>
                      item.key === line.key ? { ...item, expiryDate: event.target.value } : item))}
                  />
                  <Input
                    type="date"
                    value={line.freshnessDate}
                    title="Freshness date"
                    onChange={(event) => setPoLines((prev) => prev.map((item) =>
                      item.key === line.key ? { ...item, freshnessDate: event.target.value } : item))}
                  />
                  {poLines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPoLines((prev) => prev.filter((item) => item.key !== line.key))}
                      className="col-span-full text-left text-[10px] text-destructive"
                    >
                      Remove line {index + 1}
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="grid gap-1.5">
              <Label>Notes</Label>
              <Input value={poNotes} onChange={(event) => setPoNotes(event.target.value)} placeholder="Optional" />
            </div>
            <div className="grid gap-1.5">
              <Label>Evidence images (up to 5)</Label>
              <Input
                type="file"
                accept="image/*"
                multiple
                onChange={(event) => setPoEvidences(Array.from(event.target.files ?? []).slice(0, 5))}
              />
              {poEvidences.length > 0 && (
                <p className="font-mono text-[10px] text-muted-foreground">{poEvidences.length} file(s) attached</p>
              )}
            </div>
          </div>
          )}
          {poMode === 'import' && (
            <div className="grid gap-4">
              <p className="text-xs text-muted-foreground">
                Upload a CSV or Excel file. Columns: reference, supplier, branch, expected_at, notes, product, quantity, unit_cost.
                Rows sharing a reference become one order.
              </p>
              <div className="grid gap-1.5">
                <Label>File</Label>
                <Input
                  type="file"
                  accept=".csv,.txt,.xlsx,.xlsm"
                  onChange={(event) => setPoImportFile(event.target.files?.[0] ?? null)}
                />
                {poImportFile && <p className="font-mono text-[10px] text-muted-foreground">{poImportFile.name}</p>}
              </div>
              <div className="grid gap-1.5">
                <Label>Default branch (optional)</Label>
                <select
                  value={poBranch}
                  onChange={(event) => setPoBranch(event.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">Use branch column from file</option>
                  {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                </select>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="justify-start"
                onClick={() => {
                  const csv = `reference,supplier,branch,expected_at,notes,product,quantity,unit_cost\nPO-IMPORT-1,,${branches[0]?.name ?? ''},,,${products.data?.data?.[0]?.sku ?? 'SKU'},10,120\n`
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
                  const url = URL.createObjectURL(blob)
                  const link = document.createElement('a')
                  link.href = url
                  link.download = 'purchase-order-template.csv'
                  document.body.appendChild(link)
                  link.click()
                  link.remove()
                  URL.revokeObjectURL(url)
                }}
              >
                <FileText className="h-3.5 w-3.5" /> Download template
              </Button>
              {poImportResult && (
                <div className="rounded-xl border border-border p-3 text-sm">
                  <p>Imported: <strong>{poImportResult.imported}</strong> · Failed: <strong>{poImportResult.failed}</strong></p>
                  {poImportResult.errors.length > 0 && (
                    <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto font-mono text-[10px] text-destructive">
                      {poImportResult.errors.map((error, index) => <li key={index}>{error}</li>)}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPoDialogOpen(false)}>Cancel</Button>
            {poMode === 'manual' ? (
              <Button
                loading={createPo.isPending}
                disabled={!poLines.some((line) => line.productId) || !(poBranch || defaultBranchId)}
                onClick={() => createPo.mutate()}
              >
                Create order
              </Button>
            ) : (
              <Button loading={importPo.isPending} disabled={!poImportFile} onClick={() => importPo.mutate()}>
                Import orders
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={drawer !== null} onOpenChange={(open) => !open && setDrawer(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>{drawerTitle}</DialogTitle></DialogHeader>
          {drawerData.isLoading && <LoadingState rows={4} />}
          {drawer?.kind === 'po-detail' && (() => {
            const detailOrder = (drawerData.data as ApiEnvelope<PurchaseOrder> | null | undefined)?.data ?? drawer.order
            return (
              <div className="po-hub-print space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => printPo()}><Printer className="h-4 w-4" /> Print</Button>
                  <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(purchaseOrderLines(detailOrder), `purchase-order-${detailOrder.reference}`)}><FileText className="h-4 w-4" /> PDF</Button>
                  <Button variant="outline" size="sm" onClick={() => void exportPoImage(detailOrder)}><ImageIcon className="h-4 w-4" /> Image</Button>
                </div>
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-surface-sunken/60 p-3 text-xs sm:grid-cols-4">
                  <div><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Supplier</p><p className="mt-0.5 font-semibold">{detailOrder.supplier_name ?? 'No supplier'}</p></div>
                  <div><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Branch</p><p className="mt-0.5 font-semibold">{detailOrder.branch_name}</p></div>
                  <div><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Created</p><p className="mt-0.5 font-semibold">{formatDateTime(detailOrder.created_at)}</p></div>
                  <div><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">PO total</p><p className="mt-0.5 font-mono font-bold text-primary">{formatCurrency(detailOrder.total)}</p></div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={detailOrder.status} />
                  {detailOrder.destination && <Badge variant="outline">{detailOrder.destination === 'direct' ? 'Direct to POS/SALE' : 'To Store vault'}</Badge>}
                  {detailOrder.approved_by_name && <span className="font-mono text-[10px] text-muted-foreground">Approved by {detailOrder.approved_by_name}</span>}
                </div>
                <Table>
                  <TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Batch No</TableHead><TableHead>Expiry / Freshness</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Unit cost</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {(detailOrder.items ?? []).map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>{item.product_name ?? `Product #${item.product_id}`}</TableCell>
                        <TableCell className="font-mono text-[10px]">{item.batch_number ?? '—'}</TableCell>
                        <TableCell className="font-mono text-[10px]">
                          {item.expiry_date ? `Exp ${formatDate(item.expiry_date)}` : '—'}
                          {item.freshness_date ? ` · Fresh ${formatDate(item.freshness_date)}` : ''}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {formatNumber(item.quantity)} {item.unit_name ?? ''}
                          {item.base_quantity != null && item.base_quantity !== item.quantity && (
                            <span className="block text-[9px] text-muted-foreground">= {formatNumber(item.base_quantity)} base</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono">{formatCurrency(item.unit_cost)}</TableCell>
                        <TableCell className="text-right font-mono font-bold">{formatCurrency(item.line_total)}</TableCell>
                      </TableRow>
                    ))}
                    {(detailOrder.items ?? []).length === 0 && !drawerData.isLoading && (
                      <TableRow><TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">No items on this purchase order.</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
                {detailOrder.notes && <p className="rounded-lg bg-surface-sunken/60 px-3 py-2 text-xs text-muted-foreground">{detailOrder.notes}</p>}
              </div>
            )
          })()}
          {drawer?.kind === 'supplier-pos' && (
            <div className="space-y-2">
              {((drawerData.data as { data?: SupplierPurchase[] } | undefined)?.data ?? []).map((row) => (
                <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-surface-elevated p-3.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-primary">{row.reference}</span>
                      <StatusBadge status={row.status} />
                    </div>
                    <p className="font-mono text-[10px] text-muted-foreground">
                      {row.created_at ? formatDateTime(row.created_at) : '—'}
                      {row.expected_at ? ` · Expected ${formatDate(row.expected_at)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold">{formatCurrency(row.total)}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDrawer({
                        kind: 'po-detail',
                        order: {
                          id: row.id, reference: row.reference, status: row.status, total: row.total,
                          supplier_id: drawer.supplier.id, supplier_name: drawer.supplier.name,
                          branch_id: 0, branch_name: '', created_by: '', created_at: row.created_at ?? '',
                        },
                      })}
                    >
                      <Eye className="h-3.5 w-3.5" /> View items
                    </Button>
                  </div>
                </div>
              ))}
              {(drawerData.data as { data?: unknown[] } | undefined)?.data?.length === 0 && (
                <p className="text-sm text-muted-foreground">No purchase orders for this supplier.</p>
              )}
            </div>
          )}
          {drawer?.kind === 'supplier-payments' && (
            <div className="space-y-2">
              {((drawerData.data as { data?: SupplierPaymentRecord[] } | undefined)?.data ?? []).map((row) => (
                <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-surface-elevated p-3.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-primary">{row.reference ?? `Payment #${row.id}`}</span>
                      {row.method && <Badge variant="outline">{row.method.replace(/_/g, ' ')}</Badge>}
                    </div>
                    <p className="font-mono text-[10px] text-muted-foreground">
                      {row.created_at ? formatDateTime(row.created_at) : '—'}
                      {row.notes ? ` · ${row.notes}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold text-success">{formatCurrency(row.amount)}</span>
                    <Button variant="outline" size="sm" onClick={() => { setDrawer(null); navigate(`/suppliers/payments/${row.id}`) }}>
                      <Eye className="h-3.5 w-3.5" /> View receipt
                    </Button>
                  </div>
                </div>
              ))}
              {(drawerData.data as { data?: unknown[] } | undefined)?.data?.length === 0 && (
                <p className="text-sm text-muted-foreground">No payments recorded for this supplier.</p>
              )}
            </div>
          )}
          {Boolean(drawerData.data) && drawer?.kind !== 'po-detail' && drawer?.kind !== 'supplier-pos' && drawer?.kind !== 'supplier-payments' && (
            <div className="space-y-1">
              {((drawerData.data as { data?: unknown[] }).data ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">No records found.</p>
              )}
              {((drawerData.data as { data?: unknown[] }).data ?? []).map((entry: unknown, index: number) => {
                const row = entry as { reference?: string; invoice_number?: string; type?: string; amount?: number; total?: number; created_at?: string; date?: string; method?: string }
                return (
                  <div key={index} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs">
                    <span className="font-mono text-muted-foreground">{row.reference ?? row.invoice_number ?? row.type ?? 'Entry'}</span>
                    <span className="font-mono font-semibold">{formatCurrency(row.amount ?? row.total ?? 0)}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">{formatDateTime(row.created_at ?? row.date ?? '')}</span>
                  </div>
                )
              })}
              {drawer?.kind === 'po-ledger' && (drawerData.data as unknown[]).map((entry: unknown, index: number) => {
                const row = entry as { reference?: string; type?: string; amount: number; date?: string | null }
                return (
                  <div key={`ledger-${index}`} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs">
                    <span className="font-mono text-muted-foreground">{row.type} · {row.reference ?? '—'}</span>
                    <span className={cn('font-mono font-semibold', row.amount < 0 ? 'text-destructive' : 'text-success')}>{formatCurrency(row.amount)}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">{row.date ? formatDateTime(row.date) : '—'}</span>
                  </div>
                )
              })}
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setDrawer(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={invoicePo !== null} onOpenChange={(open) => !open && setInvoicePo(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Generate supplier invoice</DialogTitle>
            <DialogDescription>
              Uninvoiced items from {invoicePo?.reference} (PO total {formatCurrency(invoicePo?.total ?? 0)}) are pulled into a draft supplier invoice.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Supplier</Label>
              <Select value={invoiceSupplier} onValueChange={setInvoiceSupplier}>
                <SelectTrigger><SelectValue placeholder="Select supplier" /></SelectTrigger>
                <SelectContent>
                  {(supplierPicker.data?.data ?? []).map((supplier) => (
                    <SelectItem key={supplier.id} value={String(supplier.id)}>{supplier.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!invoiceSupplier && <p className="text-[10px] text-warning">This PO has no supplier; choose one to generate the invoice.</p>}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Invoice number (optional)</Label>
                <Input value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} placeholder="Supplier ref" />
              </div>
              <div className="grid gap-1.5">
                <Label>Due date (optional)</Label>
                <Input type="date" value={invoiceDueDate} onChange={(event) => setInvoiceDueDate(event.target.value)} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>Notes (optional)</Label>
              <Input value={invoiceNotes} onChange={(event) => setInvoiceNotes(event.target.value)} placeholder="Invoice remark" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInvoicePo(null)}>Cancel</Button>
            <Button
              loading={generateInvoice.isPending}
              disabled={!invoiceSupplier}
              onClick={() => generateInvoice.mutate()}
            >
              Generate invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function StatCard({ icon: Icon, label, value }: { icon: typeof Store; label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Icon className="h-3.5 w-3.5 text-primary" />
        <p className="font-mono text-[9px] uppercase tracking-wider">{label}</p>
      </div>
      <p className="mt-1.5 font-mono text-sm font-bold text-foreground">{value}</p>
    </div>
  )
}

function PoLineUnits({
  productId,
  value,
  onChange,
}: {
  productId: string
  value: string
  onChange: (unitId: string) => void
}) {
  const units = useQuery({
    queryKey: ['product-units', productId],
    queryFn: () => productUnitsApi.list(Number(productId)),
    enabled: !!productId,
  })
  const rows = (units.data?.data ?? []).filter((unit) => unit.is_active)

  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      title="Purchase unit"
      className="h-10 w-full rounded-lg border border-input bg-background px-2 text-xs"
    >
      <option value="">
        {rows.find((u) => u.is_base)?.name ?? 'Base unit'}
      </option>
      {rows.filter((unit) => !unit.is_base).map((unit) => (
        <option key={unit.id} value={unit.id}>
          {unit.name} (×{unit.conversion_factor})
        </option>
      ))}
    </select>
  )
}

function PoBatchCard({ row, onCopy }: { row: ExpiryBatch; onCopy: () => void }) {
  const days = row.days_remaining
  const dayLabel = days === null ? 'No expiry' : days < 0 ? `Expired ${Math.abs(days)}d ago` : days === 0 ? 'Expires today' : `${days}d left`

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold text-primary">{row.batch_number ?? '—'}</span>
            {row.bucket === 'expired'
              ? <StatusBadge status="expired" />
              : <Badge variant={row.bucket === 'critical' ? 'destructive' : row.bucket === 'near' ? 'warning' : row.bucket === 'at_risk' ? 'info' : 'success'}>
                  {row.bucket.replace('_', ' ')}
                </Badge>}
            {row.po_reference && <span className="font-mono text-[10px] text-muted-foreground">PO {row.po_reference}</span>}
            {row.vault_label && <Badge variant="outline">{row.vault_label}</Badge>}
          </div>
          <p className="text-sm font-semibold text-foreground">{row.product_name} <span className="font-mono text-[10px] font-normal text-muted-foreground">· {row.sku}</span></p>
          <p className="font-mono text-[10px] text-muted-foreground">
            {row.supplier_name ?? 'No supplier'} · {row.branch_name ?? '—'} · Stocked {row.stocked_at ? formatDate(row.stocked_at) : '—'}
            {row.expiry_date ? ` · Exp ${formatDate(row.expiry_date)} (${dayLabel})` : ` · ${dayLabel}`}
            {row.freshness_expiry_date ? ` · Freshness until ${formatDate(row.freshness_expiry_date)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[10px]">
            <div><span className="block text-muted-foreground">Qty</span><span className="font-bold text-foreground">{formatNumber(row.quantity_available)}</span></div>
            <div><span className="block text-muted-foreground">Unit cost</span><span className="font-bold text-foreground">{formatCurrency(row.cost_price)}</span></div>
            <div className="col-span-2"><span className="block text-muted-foreground">Batch value</span><span className="font-bold text-primary">{formatCurrency(row.value)}</span></div>
          </div>
          <CardActions
            actions={[{ label: 'Copy Batch No', icon: <Copy className="h-3.5 w-3.5" />, onClick: onCopy }]}
          />
        </div>
      </CardContent>
    </Card>
  )
}

function PayableCard({
  invoice,
  onView,
  onRecordPayment,
}: {
  invoice: SupplierInvoice
  onView: () => void
  onRecordPayment: () => void
}) {
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold text-primary">{invoice.reference}</span>
            <StatusBadge status={invoice.status} />
            {invoice.invoice_number && <span className="font-mono text-[10px] text-muted-foreground">{invoice.invoice_number}</span>}
            {invoice.source_reference && <span className="font-mono text-[10px] text-muted-foreground">· {invoice.source_reference}</span>}
          </div>
          <p className="text-sm font-semibold text-foreground">{invoice.supplier_name ?? 'Supplier'}</p>
          <p className="font-mono text-[10px] text-muted-foreground">
            Issued {invoice.issue_date ? formatDate(invoice.issue_date) : '—'}
            {invoice.due_date ? ` · Due ${formatDate(invoice.due_date)}` : ''}
            {' · Invoiced '}{formatCurrency(invoice.total)}
            {' · Allocated '}{formatCurrency(invoice.amount_allocated)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-right">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Payable balance</p>
            <p className={cn('font-mono text-base font-bold', Number(invoice.balance_due) > 0 ? 'text-warning' : 'text-success')}>
              {formatCurrency(invoice.balance_due)}
            </p>
          </div>
          <CardActions actions={[
            { label: 'View invoice', icon: <Eye className="h-3.5 w-3.5" />, onClick: onView },
            ...(Number(invoice.balance_due) > 0 ? [{
              label: 'Payables', icon: <Wallet className="h-3.5 w-3.5" />, onClick: onRecordPayment,
            }] : []),
          ]} />
        </div>
      </CardContent>
    </Card>
  )
}
