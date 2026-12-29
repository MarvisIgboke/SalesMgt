import { useRef, useState, type ReactNode } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ArrowUpRight,
  Ban,
  Boxes,
  Calendar,
  CheckCircle2,
  Clock3,
  Copy,
  Download,
  Eye,
  FileText,
  ImageIcon,
  Landmark,
  Package,
  Plus,
  Printer,
  Receipt,
  Search,
  Store,
  Table2,
  Wallet,
  X,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { CardActions, type CardAction } from '@/components/common/card-actions'
import { LIST_PAGE_SIZE } from '@/components/common/card-list'
import { ViewSwitch } from '@/components/common/view-switch'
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
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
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
import { supplierPayableApi, type SupplierPayment } from '@/lib/api/endpoints/supplier-payables'
import { usePoInvoiceAction } from '@/features/suppliers/po-invoice-action'
import { LedgerEntryCard, type LedgerEntryView } from '@/features/suppliers/ledger-entry-card'
import { downloadPoImportTemplate } from '@/features/suppliers/po-import-template'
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
  const poInvoice = usePoInvoiceAction(undefined, () => void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] }))

  const [tab, setTab] = useState('suppliers')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [globalSupplier, setGlobalSupplier] = useState('all')
  const [globalFrom, setGlobalFrom] = useState('')
  const [globalTo, setGlobalTo] = useState('')
  const [from, setFrom] = useState(DEFAULT_FROM)
  const [to, setTo] = useState(DEFAULT_TO)
  const [supplierSearch, setSupplierSearch] = useState('')
  const [poSearch, setPoSearch] = useState('')
  const [poStatus, setPoStatus] = useState('all')
  const [paymentStatus, setPaymentStatus] = useState('all')
  const [supplierPage, setSupplierPage] = useState(1)
  const [poPage, setPoPage] = useState(1)
  const [batchPage, setBatchPage] = useState(1)
  const [paymentsPage, setPaymentsPage] = useState(1)
  const [payableType, setPayableType] = useState('all')
  const [batchSearch, setBatchSearch] = useState('')
  const [batchSearchInput, setBatchSearchInput] = useState('')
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
  const [form, setForm] = useState<SupplierInput>({ name: '', contact_name: '', phone: '', email: '', address: '', description: '' })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] })

  const lastDayOfMonth = (ym: string) => {
    const [y, m] = ym.split('-').map(Number)
    return new Date(y, m, 0).toLocaleDateString('en-CA')
  }
  const dateParams = { from: `${from}-01`, to: lastDayOfMonth(to) }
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
    queryKey: ['supplier-hub', 'orders', poPage, poStatus, paymentStatus, poSearch, from, to, globalSupplier, globalFrom, globalTo],
    queryFn: () => purchasingApi.orders({
      page: poPage,
      per_page: 15,
      status: poStatus === 'all' ? undefined : poStatus,
      payment_status: paymentStatus === 'all' ? undefined : paymentStatus as 'paid' | 'unpaid',
      search: poSearch || undefined,
      supplier_id: globalSupplier === 'all' ? undefined : Number(globalSupplier),
      from: globalFrom || undefined,
      to: globalTo || undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const poBatches = useQuery({
    queryKey: ['supplier-hub', 'po-batches', batchPage, batchSearch, globalSupplier, globalFrom, globalTo],
    queryFn: () => inventoryApi.batches({
      page: batchPage,
      per_page: LIST_PAGE_SIZE,
      search: batchSearch || undefined,
      supplier_id: globalSupplier === 'all' ? undefined : Number(globalSupplier),
      date_from: globalFrom || undefined,
      date_to: globalTo || undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const payments = useQuery({
    queryKey: ['supplier-hub', 'payments', paymentsPage, globalSupplier, globalFrom, globalTo],
    queryFn: () => supplierPayableApi.payments({
      page: paymentsPage,
      per_page: LIST_PAGE_SIZE,
      supplier_id: globalSupplier === 'all' ? undefined : Number(globalSupplier),
      from: globalFrom || undefined,
      to: globalTo || undefined,
    }),
    enabled: tab === 'payments',
    placeholderData: (prev) => prev,
  })
  const paymentsExport = useQuery({
    queryKey: ['supplier-hub', 'payments-export', globalSupplier, globalFrom, globalTo],
    queryFn: () => supplierPayableApi.payments({
      per_page: 500,
      supplier_id: globalSupplier === 'all' ? undefined : Number(globalSupplier),
      from: globalFrom || undefined,
      to: globalTo || undefined,
    }),
    enabled: tab === 'payments',
  })
  const payableSupplierList = useQuery({
    queryKey: ['supplier-hub', 'payable-suppliers'],
    queryFn: () => suppliersApi.list({ per_page: 100 }),
  })
  const payableSheets = useQueries({
    queries: (payableSupplierList.data?.data ?? []).map((supplier) => ({
      queryKey: ['supplier-hub', 'payable-sheet', supplier.id],
      queryFn: () => supplierPayableApi.payableSheet(supplier.id),
      enabled: tab === 'payables' || tab === 'spreadsheet',
    })),
  })
  const sheetRows = payableSheets.flatMap((q) => {
    const sheet = q.data?.data
    if (! sheet) return []
    return sheet.rows.map((row) => ({ ...row, supplier_id: sheet.supplier.id, supplier_name: sheet.supplier.name }))
  }).sort((a, b) => a.id - b.id)
  const sheetTotals = payableSheets.reduce((acc, q) => {
    const t = q.data?.data.totals
    if (! t) return acc
    return {
      po_total: acc.po_total + t.po_total,
      invoiced: acc.invoiced + t.invoiced,
      paid: acc.paid + t.paid,
      balance_due: acc.balance_due + t.balance_due,
    }
  }, { po_total: 0, invoiced: 0, paid: 0, balance_due: 0 })
  const matchesGlobalSupplier = (supplierId?: number | null, supplierName?: string | null): boolean => {
    if (globalSupplier === 'all') return true
    if (supplierId !== undefined && supplierId !== null && String(supplierId) === globalSupplier) return true
    const selected = (payableSupplierList.data?.data ?? []).find((s) => String(s.id) === globalSupplier)
    return !!selected && !!supplierName && selected.name === supplierName
  }
  const inGlobalDate = (date?: string | null): boolean => {
    const day = (date ?? '').slice(0, 10)
    return (!globalFrom || day >= globalFrom) && (!globalTo || day <= globalTo)
  }
  const buildGlobalExportLines = (): string[] => {
    const title = `SUPPLIERS / PO — ${tab.toUpperCase()}`
    const scope = `Supplier: ${globalSupplier === 'all' ? 'All' : (payableSupplierList.data?.data.find((s) => String(s.id) === globalSupplier)?.name ?? globalSupplier)} | Date: ${globalFrom || 'start'} → ${globalTo || 'today'}`
    const lines = [title, scope, '']
    if (tab === 'suppliers') {
      lines.push('SUPPLIER,CONTACT,PHONE,STATUS,POs,SPEND,PAYABLE')
      for (const s of (suppliers.data?.data ?? []).filter((s) => matchesGlobalSupplier(s.id) && inGlobalDate(s.created_at))) {
        lines.push([s.name, s.contact_name ?? '', s.phone ?? '', s.is_active ? 'Active' : 'Disabled', s.orders_count ?? 0, s.total_purchases, s.outstanding_balance].join(','))
      }
    } else if (tab === 'orders') {
      lines.push('PO REF,SUPPLIER,BRANCH,VAULT,STATUS,INVOICE,TOTAL,CREATED')
      for (const o of (orders.data?.data ?? []).filter((o) => matchesGlobalSupplier(o.supplier_id, o.supplier_name) && inGlobalDate(o.created_at))) {
        lines.push([o.reference, o.supplier_name ?? '', o.branch_name, o.destination_label ?? '', o.status, o.invoice_reference ?? '', o.total, o.created_at ?? ''].join(','))
      }
    } else if (tab === 'batches') {
      lines.push('BATCH NO,PRODUCT,SKU,PO REF,VAULT,BRANCH,QTY,COST,VALUE,EXPIRY')
      for (const b of (poBatches.data?.data ?? []).filter((b) => matchesGlobalSupplier(b.supplier_id, b.supplier_name) && inGlobalDate(b.stocked_at))) {
        lines.push([b.batch_number ?? '', b.product_name, b.sku, b.po_reference ?? '', b.vault_label ?? '', b.branch_name ?? '', b.quantity_available, b.cost_price, b.value, b.expiry_date ?? ''].join(','))
      }
    } else if (tab === 'payments') {
      lines.push('PAYMENT REF,SUPPLIER,DATE,AMOUNT,METHOD,BANK REF,RECEIPT,STATUS,NOTES')
      for (const p of (paymentsExport.data?.data ?? paymentRows).filter((p) => matchesGlobalSupplier(p.supplier_id, p.supplier_name) && inGlobalDate(p.payment_date ?? p.created_at))) {
        lines.push([p.reference, p.supplier_name ?? '', p.payment_date ?? '', p.amount, p.method ?? '', p.bank_reference ?? '', p.receipt_reference ?? '', p.status, p.notes ?? ''].join(','))
      }
    } else {
      lines.push('DATE / TIME,SUPPLIER,TYPE,REFERENCES,DEBIT,CREDIT,BALANCE')
      for (const r of sheetRows.filter((r) => matchesGlobalSupplier(r.supplier_id, r.supplier_name) && inGlobalDate(r.created_at ?? r.date))) {
        lines.push([formatDateTime(r.created_at ?? r.date ?? ''), r.supplier_name, r.type.replace(/_/g, ' '), [r.po_reference, r.invoice_reference, r.payment_reference, r.receipt_reference].filter(Boolean).join(' '), r.debit, r.credit, r.balance].join(','))
      }
    }
    return lines
  }
  const supplierRows = (suppliers.data?.data ?? []).filter((s) => matchesGlobalSupplier(s.id) && inGlobalDate(s.created_at))
  const orderRows = (orders.data?.data ?? []).filter((o) => matchesGlobalSupplier(o.supplier_id, o.supplier_name) && inGlobalDate(o.created_at))
  const batchRowsFiltered = (poBatches.data?.data ?? []).filter((b) => matchesGlobalSupplier(b.supplier_id, b.supplier_name) && inGlobalDate(b.stocked_at))
  const paymentRows: SupplierPayment[] = (payments.data?.data ?? []).filter((p) => matchesGlobalSupplier(p.supplier_id, p.supplier_name) && inGlobalDate(p.payment_date ?? p.created_at))
  const filteredPaymentStats = {
    total: paymentRows.reduce((s, p) => s + Number(p.amount ?? 0), 0),
    receipts: paymentRows.filter((p) => p.receipt_reference || p.receipt_id).length,
    suppliers: new Set(paymentRows.map((p) => p.supplier_id)).size,
  }
  const globalSheetRows = sheetRows.filter((r) => matchesGlobalSupplier(r.supplier_id, r.supplier_name) && inGlobalDate(r.created_at ?? r.date))
  const filteredSupplierStats = {
    count: supplierRows.length,
    active: supplierRows.filter((s) => s.is_active).length,
    spend: supplierRows.reduce((s, row) => s + Number(row.total_purchases ?? 0), 0),
    payable: supplierRows.reduce((s, row) => s + Number(row.outstanding_balance ?? 0), 0),
  }
  const filteredOrderValue = orderRows.reduce((s, row) => s + Number(row.total ?? 0), 0)
  const filteredBatchStats = {
    value: batchRowsFiltered.reduce((s, row) => s + Number(row.value ?? 0), 0),
    quantity: batchRowsFiltered.reduce((s, row) => s + Number(row.quantity_available ?? 0), 0),
    atRisk: batchRowsFiltered.filter((row) => ['expired', 'critical', 'near'].includes(row.bucket)).length,
    overdueFreshness: batchRowsFiltered.filter((row) => row.freshness_expired).length,
  }
  const filteredSheetTotals = (() => {
    const latest = new Map<number, number>()
    for (const row of globalSheetRows) latest.set(row.supplier_id, Number(row.balance ?? 0))
    return {
      po_total: sheetTotals.po_total && globalSupplier === 'all' && !globalFrom && !globalTo
        ? sheetTotals.po_total
        : filteredOrderValue,
      invoiced: globalSheetRows.reduce((s, r) => s + Number(r.debit ?? 0), 0),
      paid: globalSheetRows.reduce((s, r) => s + Number(r.credit ?? 0), 0),
      balance_due: [...latest.values()].reduce((s, v) => s + v, 0),
    }
  })()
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

  const downloadPoTemplate = () => downloadPoImportTemplate({
    products: products.data?.data ?? [],
    branchName: branches.find((b) => String(b.id) === (poBranch || String(defaultBranchId ?? '')))?.name ?? branches[0]?.name ?? '',
    supplierName: poSupplier ? (suppliers.data?.data ?? []).find((s) => String(s.id) === poSupplier)?.name ?? '' : '',
    expectedAt: poExpected,
    notes: poNotes,
  })

  const exportBatchList = async () => {
    try {
      const res = await inventoryApi.batches({
        per_page: 500,
        search: batchSearch || undefined,
      })
      const rows = res.data
      const lines = [
        'PO BATCH LIST',
        `Batch No: ${batchSearch || 'all'}`,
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
      triggerDownload(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), 'po-batch-list.csv')
      toast.success('PO batch list exported as CSV')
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

      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-primary/20 bg-surface-elevated px-4 py-3 shadow-[0_12px_34px_-26px_rgba(0,0,0,0.45)]">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">Global filter</span>
        <select
          aria-label="Global supplier filter"
          value={globalSupplier}
          onChange={(e) => { setGlobalSupplier(e.target.value); setSupplierPage(1); setPoPage(1); setBatchPage(1); setPaymentsPage(1) }}
          className="h-9 w-56 rounded-lg border border-input bg-background px-3 text-sm"
        >
          <option value="all">All suppliers</option>
          {(payableSupplierList.data?.data ?? []).map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
        </select>
        <Calendar className="h-4 w-4 text-primary" />
        <Input type="date" aria-label="Global from date" value={globalFrom} onChange={(e) => { setGlobalFrom(e.target.value); setSupplierPage(1); setPoPage(1); setBatchPage(1); setPaymentsPage(1) }} className="h-9 w-40 text-xs" />
        <span className="text-xs text-muted-foreground">→</span>
        <Input type="date" aria-label="Global to date" value={globalTo} onChange={(e) => { setGlobalTo(e.target.value); setSupplierPage(1); setPoPage(1); setBatchPage(1); setPaymentsPage(1) }} className="h-9 w-40 text-xs" />
        {(globalSupplier !== 'all' || globalFrom || globalTo) && (
          <Button variant="ghost" size="sm" onClick={() => { setGlobalSupplier('all'); setGlobalFrom(''); setGlobalTo(''); setSupplierPage(1); setPoPage(1); setBatchPage(1); setPaymentsPage(1) }}>
            <X className="h-3.5 w-3.5" /> Clear all
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          <ViewSwitch value={viewMode} onChange={setViewMode} />
          <CardActions
            actions={[
              { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => window.print() },
              { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => downloadAccountingPdf(buildGlobalExportLines(), `suppliers-${tab}`) },
              { label: 'Image', icon: <ImageIcon className="h-3.5 w-3.5" />, onClick: () => void downloadAccountingImage(buildGlobalExportLines(), `suppliers-${tab}`) },
            ]}
          />
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="suppliers">Suppliers</TabsTrigger>
          <TabsTrigger value="orders">Purchase Orders</TabsTrigger>
          <TabsTrigger value="batches">PO Batch List</TabsTrigger>
          <TabsTrigger value="payables">Payable List</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="spreadsheet">Spreadsheet</TabsTrigger>
        </TabsList>

        <TabsContent value="suppliers" className="space-y-4">
          <SummaryHeader
            icon={<Store className="h-5 w-5" />}
            title="Suppliers"
            count={suppliers.data?.meta.total ?? 0}
            subtitle="Vendor directory, purchase spend and outstanding payable"
            accent="from-primary via-info to-success"
            heroLabel="Total payable"
            heroValue={formatCurrency(filteredSupplierStats.payable)}
            heroTone="text-warning"
            ribbon={[
              { label: 'Total suppliers', value: formatNumber(filteredSupplierStats.count) },
              { label: 'Active suppliers', value: formatNumber(filteredSupplierStats.active) },
              { label: 'Total spend', value: formatCurrency(filteredSupplierStats.spend) },
            ]}
          />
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
          {!suppliers.isLoading && supplierRows.length === 0 && (
            <EmptyState title="No suppliers" description="Add your first supplier to start tracking spend." icon={<Store className="h-6 w-6" />} />
          )}
          {viewMode === 'cards' ? (
            <div className="grid gap-3 lg:grid-cols-2">
              {supplierRows.map((supplier) => (
                <Card
                  key={supplier.id}
                  role="link"
                  tabIndex={0}
                  aria-label={`Open ${supplier.name} details`}
                  onClick={() => navigate(`/suppliers/${supplier.id}`)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      navigate(`/suppliers/${supplier.id}`)
                    }
                  }}
                  className="cursor-pointer transition-all hover:border-primary/50 hover:shadow-[0_12px_32px_-24px_rgba(0,0,0,0.5)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                >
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
                    <div onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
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
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
              <Table>
                <TableHeader><TableRow className="bg-surface-sunken/70">
                  <TableHead className="font-mono text-[10px] uppercase">Supplier</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Contact</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Phone / Email</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Status</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Spend</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">POs</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Payable</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Actions</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {supplierRows.map((supplier) => (
                    <TableRow key={supplier.id} className="hover:bg-surface-sunken/40">
                      <TableCell className="whitespace-nowrap">
                        <button type="button" className="text-left font-semibold text-primary hover:underline" onClick={() => navigate(`/suppliers/${supplier.id}`)}>
                          {supplier.name}
                        </button>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{supplier.contact_name ?? '—'}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {supplier.phone ?? '—'}{supplier.email ? ` · ${supplier.email}` : ''}
                      </TableCell>
                      <TableCell><Badge variant={supplier.is_active ? 'success' : 'outline'}>{supplier.is_active ? 'Active' : 'Disabled'}</Badge></TableCell>
                      <TableCell className="text-right font-mono text-xs font-bold">{formatCurrency(supplier.total_purchases)}</TableCell>
                      <TableCell className="text-right font-mono text-xs font-bold">{formatNumber(supplier.orders_count ?? 0)}</TableCell>
                      <TableCell className={cn('text-right font-mono text-xs font-bold', Number(supplier.outstanding_balance) > 0 && 'text-warning')}>
                        {formatCurrency(supplier.outstanding_balance)}
                      </TableCell>
                      <TableCell className="text-right">
                        <CardActions iconOnly actions={[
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
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <Pagination page={supplierPage} lastPage={suppliers.data?.meta?.last_page ?? 1} total={suppliers.data?.meta?.total} totalLabel="suppliers" isFetching={suppliers.isFetching} onPageChange={setSupplierPage} />
        </TabsContent>

        <TabsContent value="orders" className="space-y-4">
          <SummaryHeader
            icon={<Package className="h-5 w-5" />}
            title="Purchase Orders"
            count={orders.data?.meta.total ?? 0}
            subtitle="1 PO → 1 Invoice · assigned to POS / SALE or Store vault"
            accent="from-primary via-info to-success"
            heroLabel="PO value"
            heroValue={formatCurrency(filteredOrderValue)}
            heroTone="text-primary"
            ribbon={[
              { label: 'Total POs', value: formatNumber(orders.data?.meta.total ?? orderRows.length) },
              { label: 'Invoiced (this page)', value: formatNumber(orderRows.filter((o) => o.invoice_id).length) },
              { label: 'Pending approval', value: formatNumber(orderRows.filter((o) => o.status === 'pending_approval').length) },
            ]}
          />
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
          {!orders.isLoading && orderRows.length === 0 && (
            <EmptyState title="No purchase orders" description="Adjust filters or raise a new order." icon={<Package className="h-6 w-6" />} />
          )}
          {viewMode === 'cards' ? (
            <div className="grid gap-3 lg:grid-cols-2">
              {orderRows.map((order) => (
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
                      ...(canCreateInvoice ? [poInvoice.actionFor(order)] : []),
                      { label: 'Payments', icon: <Receipt className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'po-payments', order }) },
                      { label: 'Ledger', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'po-ledger', order }) },
                    ] satisfies CardAction[]} />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
              <Table>
                <TableHeader><TableRow className="bg-surface-sunken/70">
                  <TableHead className="font-mono text-[10px] uppercase">PO Ref</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Supplier</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Branch</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Vault</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Status</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Invoice</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Total</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Created</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Actions</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {orderRows.map((order) => (
                    <TableRow key={order.id} className="hover:bg-surface-sunken/40">
                      <TableCell className="whitespace-nowrap font-mono text-xs font-bold text-primary">{order.reference}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{order.supplier_name ?? 'No supplier'}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{order.branch_name}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{order.destination_label ?? (order.destination === 'store' ? 'Store Vault' : 'POS / SALE Vault')}</TableCell>
                      <TableCell><StatusBadge status={order.status} /></TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{order.invoice_reference ?? '—'}</TableCell>
                      <TableCell className="text-right font-mono text-xs font-bold">{formatCurrency(order.total)}</TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatDate(order.created_at)}</TableCell>
                      <TableCell className="text-right">
                        <CardActions iconOnly actions={[
                          { label: 'Items & details', icon: <Eye className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'po-detail', order }) },
                          ...(canCreateInvoice ? [poInvoice.actionFor(order)] : []),
                          { label: 'Payments', icon: <Receipt className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'po-payments', order }) },
                          { label: 'Ledger', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'po-ledger', order }) },
                        ] satisfies CardAction[]} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <Pagination page={poPage} lastPage={orders.data?.meta?.last_page ?? 1} total={orders.data?.meta?.total} totalLabel="orders" isFetching={orders.isFetching} onPageChange={setPoPage} />
        </TabsContent>

        <TabsContent value="batches" className="space-y-4">
          <Card className="overflow-hidden border-primary/20 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
            <div className="h-1 bg-gradient-to-r from-primary via-info to-success" />
            <CardContent className="space-y-5 p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
                    <Boxes className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold tracking-tight text-foreground">PO Batch List</h2>
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                        {formatNumber(poBatches.data?.meta.total ?? 0)} batches
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">Batch-level traceability · filter by Batch No and stocked date</p>
                  </div>
                </div>
                <div className="rounded-2xl border border-primary/20 bg-primary/5 px-4 py-2.5 text-right">
                  <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Stock value</p>
                  <p className="mt-0.5 font-mono text-xl font-extrabold tracking-tight text-primary">
                    {formatCurrency(filteredBatchStats.value)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
                <div className="flex items-center justify-center gap-2 px-2">
                  <Package className="h-3.5 w-3.5 text-primary" />
                  <div className="min-w-0 text-center">
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Units in stock</p>
                    <p className="mt-0.5 truncate font-mono text-sm font-bold text-foreground">
                      {formatNumber(filteredBatchStats.quantity)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-2 px-2">
                  <Clock3 className="h-3.5 w-3.5 text-warning" />
                  <div className="min-w-0 text-center">
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Expiring / expired</p>
                    <p className="mt-0.5 truncate font-mono text-sm font-bold text-warning">
                      {formatNumber(filteredBatchStats.atRisk)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-2 px-2">
                  <Calendar className="h-3.5 w-3.5 text-info" />
                  <div className="min-w-0 text-center">
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Freshness overdue</p>
                    <p className="mt-0.5 truncate font-mono text-sm font-bold text-info">
                      {formatNumber(filteredBatchStats.overdueFreshness)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-border/70 bg-surface-sunken/50 p-3">
                <div className="relative min-w-52 flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={batchSearchInput}
                    onChange={(event) => { setBatchSearchInput(event.target.value); batchSearchDebounced.current(event.target.value) }}
                    placeholder="Filter by Batch No or PO reference…"
                    className="h-10 pl-9"
                  />
                </div>
                {batchSearch && (
                  <Button variant="ghost" size="sm" onClick={() => { setBatchPage(1); setBatchSearchInput(''); setBatchSearch('') }}>
                    <X className="h-3.5 w-3.5" /> Clear
                  </Button>
                )}
                <div className="ml-auto flex items-center gap-2">
                  <CardActions
                    actions={[
                      { label: 'CSV', icon: <FileText className="h-3.5 w-3.5" />, onClick: exportBatchList },
                    ]}
                  />
                </div>
              </div>

              {poBatches.isLoading && <LoadingState rows={4} />}
              {poBatches.isError && <ErrorState error={poBatches.error} onRetry={() => poBatches.refetch()} />}
              {!poBatches.isLoading && batchRowsFiltered.length === 0 && (
                <div className="rounded-2xl border border-dashed border-border bg-surface-sunken/40 py-6">
                  <EmptyState title="No PO batches" description="Adjust the Batch No or date filter." icon={<Boxes className="h-6 w-6" />} />
                </div>
              )}
              {viewMode === 'cards' ? (
                <div className="grid gap-3.5 md:grid-cols-2">
                  {batchRowsFiltered.map((row) => (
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
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
                  <Table>
                    <TableHeader><TableRow className="bg-surface-sunken/70">
                      <TableHead className="font-mono text-[10px] uppercase">Batch No</TableHead>
                      <TableHead className="font-mono text-[10px] uppercase">Product / SKU</TableHead>
                      <TableHead className="font-mono text-[10px] uppercase">PO Ref</TableHead>
                      <TableHead className="font-mono text-[10px] uppercase">Vault</TableHead>
                      <TableHead className="font-mono text-[10px] uppercase">Branch</TableHead>
                      <TableHead className="text-right font-mono text-[10px] uppercase">Qty</TableHead>
                      <TableHead className="text-right font-mono text-[10px] uppercase">Cost</TableHead>
                      <TableHead className="text-right font-mono text-[10px] uppercase">Value</TableHead>
                      <TableHead className="font-mono text-[10px] uppercase">Expiry / Freshness</TableHead>
                      <TableHead className="font-mono text-[10px] uppercase">Status</TableHead>
                      <TableHead className="text-right font-mono text-[10px] uppercase">Action</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {batchRowsFiltered.map((row) => (
                        <TableRow key={row.id} className="hover:bg-surface-sunken/40">
                          <TableCell className="whitespace-nowrap font-mono text-xs font-bold text-primary">{row.batch_number ?? '—'}</TableCell>
                          <TableCell className="text-xs">{row.product_name} <span className="font-mono text-[10px] text-muted-foreground">· {row.sku}</span></TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{row.po_reference ?? '—'}</TableCell>
                          <TableCell className="whitespace-nowrap text-xs">{row.vault_label ?? row.vault}</TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{row.branch_name ?? '—'}</TableCell>
                          <TableCell className="text-right font-mono text-xs font-bold">{formatNumber(row.quantity_available)}</TableCell>
                          <TableCell className="text-right font-mono text-xs">{formatCurrency(row.cost_price)}</TableCell>
                          <TableCell className="text-right font-mono text-xs font-bold text-primary">{formatCurrency(row.value)}</TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">
                            {row.expiry_date ? `Exp ${formatDate(row.expiry_date)}` : 'No expiry'}
                            {row.freshness_expiry_date ? ` · Fresh ${formatDate(row.freshness_expiry_date)}` : ''}
                          </TableCell>
                          <TableCell><Badge variant={row.bucket === 'expired' || row.bucket === 'critical' ? 'destructive' : row.bucket === 'near' ? 'warning' : 'success'}>{row.bucket.replace('_', ' ')}</Badge></TableCell>
                          <TableCell className="text-right">
                            <CardActions iconOnly actions={[{ label: 'Copy Batch No', icon: <Copy className="h-3.5 w-3.5" />, onClick: () => {
                              void navigator.clipboard?.writeText(row.batch_number ?? row.sku ?? '')
                              toast.success('Batch reference copied')
                            } }]} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              <Pagination
                page={poBatches.data?.meta.current_page ?? batchPage}
                lastPage={poBatches.data?.meta.last_page ?? 1}
                total={poBatches.data?.meta.total}
                totalLabel="batches"
                isFetching={poBatches.isFetching}
                onPageChange={setBatchPage}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payables" className="space-y-4">
          <Card className="overflow-hidden border-warning/25 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
            <div className="h-1 bg-gradient-to-r from-warning via-primary to-success" />
            <CardContent className="space-y-5 p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-warning/12 text-warning ring-1 ring-warning/20">
                    <Wallet className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold tracking-tight text-foreground">Ledger &amp; Payable</h2>
                      <span className="rounded-full bg-warning/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-warning">
                        {formatNumber(globalSheetRows.length)} entries
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">One balance sheet: PO / Invoice charges vs Payment / Receipt credits</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Amount payable to suppliers</p>
                  <p className="mt-0.5 font-mono text-2xl font-extrabold tracking-tight text-warning">
                    {formatCurrency(filteredSheetTotals.balance_due)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
                <div className="flex items-center justify-center gap-2 px-2">
                  <Package className="h-3.5 w-3.5 text-primary" />
                  <div className="min-w-0 text-center">
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Total POs</p>
                    <p className="mt-0.5 truncate font-mono text-sm font-bold text-foreground">{formatCurrency(filteredSheetTotals.po_total)}</p>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-2 px-2">
                  <FileText className="h-3.5 w-3.5 text-info" />
                  <div className="min-w-0 text-center">
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Invoiced (Dr)</p>
                    <p className="mt-0.5 truncate font-mono text-sm font-bold text-info">{formatCurrency(filteredSheetTotals.invoiced)}</p>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-2 px-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  <div className="min-w-0 text-center">
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Paid (Cr)</p>
                    <p className="mt-0.5 truncate font-mono text-sm font-bold text-success">{formatCurrency(filteredSheetTotals.paid)}</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-border/70 bg-surface-sunken/50 p-3">
                <Select value={payableType} onValueChange={setPayableType}>
                  <SelectTrigger className="h-10 w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All entries</SelectItem>
                    <SelectItem value="invoice_charge">Invoice / PO (Dr)</SelectItem>
                    <SelectItem value="credit">Payment / Credit note (Cr)</SelectItem>
                  </SelectContent>
                </Select>
                {payableType !== 'all' && (
                  <Button variant="ghost" size="sm" onClick={() => setPayableType('all')}>
                    <X className="h-3.5 w-3.5" /> Clear
                  </Button>
                )}
              </div>

              {(() => {
                const rows = globalSheetRows.filter((row) =>
                  payableType === 'all'
                  || (payableType === 'credit' ? row.credit > 0 : row.type === payableType),
                )
                if (rows.length === 0) {
                  return (
                    <div className="rounded-2xl border border-dashed border-border bg-surface-sunken/40 py-6">
                      <EmptyState title="No ledger entries" description="Generate an invoice from a PO to start the supplier balance sheet." icon={<Wallet className="h-6 w-6" />} />
                    </div>
                  )
                }
                return viewMode === 'cards' ? (
                  <div className="space-y-2.5">
                    {rows.map((entry) => (
                      <LedgerEntryCard
                        key={`${entry.supplier_id}-${entry.id}`}
                        entry={entry}
                        maxBalance={Math.max(...rows.map((row) => Number(row.balance ?? 0)), 1)}
                        showSupplier
                        onViewInvoice={entry.supplier_invoice_id
                          ? () => navigate(`/suppliers/invoices/${entry.supplier_invoice_id}`)
                          : undefined}
                        receiptAction={entry.supplier_payment_id
                          ? { label: 'View receipt', onClick: () => navigate(`/suppliers/payments/${entry.supplier_payment_id}`) }
                          : null}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
                    <Table>
                      <TableHeader><TableRow className="bg-surface-sunken/70">
                        <TableHead className="font-mono text-[10px] uppercase">Date / Time</TableHead>
                        <TableHead className="font-mono text-[10px] uppercase">Supplier</TableHead>
                        <TableHead className="font-mono text-[10px] uppercase">Type</TableHead>
                        <TableHead className="font-mono text-[10px] uppercase">References</TableHead>
                        <TableHead className="text-right font-mono text-[10px] uppercase">Debit (Dr)</TableHead>
                        <TableHead className="text-right font-mono text-[10px] uppercase">Credit (Cr)</TableHead>
                        <TableHead className="text-right font-mono text-[10px] uppercase">Balance due</TableHead>
                        <TableHead className="text-right font-mono text-[10px] uppercase">Actions</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {rows.map((entry) => (
                          <TableRow key={`${entry.supplier_id}-${entry.id}`} className="hover:bg-surface-sunken/40">
                            <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatDateTime(entry.created_at ?? entry.date ?? '')}</TableCell>
                            <TableCell className="whitespace-nowrap text-xs font-semibold">{entry.supplier_name}</TableCell>
                            <TableCell><Badge variant={Number(entry.debit) > 0 ? 'warning' : 'success'}>{entry.type.replace(/_/g, ' ')}</Badge></TableCell>
                            <TableCell className="font-mono text-[10px] text-muted-foreground">
                              {[entry.po_reference, entry.invoice_reference, entry.payment_reference, entry.receipt_reference].filter(Boolean).join(' · ') || '—'}
                            </TableCell>
                            <TableCell className={cn('text-right font-mono text-xs font-bold', Number(entry.debit) > 0 ? 'text-warning' : 'text-muted-foreground/40')}>
                              {Number(entry.debit) > 0 ? formatCurrency(entry.debit) : '—'}
                            </TableCell>
                            <TableCell className={cn('text-right font-mono text-xs font-bold', Number(entry.credit) > 0 ? 'text-success' : 'text-muted-foreground/40')}>
                              {Number(entry.credit) > 0 ? formatCurrency(entry.credit) : '—'}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs font-bold text-foreground">{formatCurrency(entry.balance)}</TableCell>
                            <TableCell className="text-right">
                              <CardActions iconOnly actions={[
                                ...(entry.supplier_invoice_id ? [{
                                  label: 'View invoice', icon: <Eye className="h-3.5 w-3.5" />,
                                  onClick: () => navigate(`/suppliers/invoices/${entry.supplier_invoice_id}`),
                                }] : []),
                                ...(entry.supplier_payment_id ? [{
                                  label: 'View receipt', icon: <Receipt className="h-3.5 w-3.5" />,
                                  onClick: () => navigate(`/suppliers/payments/${entry.supplier_payment_id}`),
                                }] : []),
                              ]} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
          <SummaryHeader
            icon={<Receipt className="h-5 w-5" />}
            title="Payments"
            count={payments.data?.meta.total ?? 0}
            subtitle="All confirmed payments and receipts to suppliers"
            accent="from-success via-primary to-info"
            heroLabel="Total paid"
            heroValue={formatCurrency(filteredPaymentStats.total)}
            heroTone="text-success"
            ribbon={[
              { label: 'Payments', value: formatNumber(paymentRows.length) },
              { label: 'Receipts issued', value: formatNumber(filteredPaymentStats.receipts) },
              { label: 'Suppliers paid', value: formatNumber(filteredPaymentStats.suppliers) },
            ]}
          />
          {payments.isLoading && <LoadingState rows={4} />}
          {payments.isError && <ErrorState error={payments.error} onRetry={() => payments.refetch()} />}
          {!payments.isLoading && paymentRows.length === 0 && (
            <EmptyState title="No payments" description="Record a payment from Ledger & Payable or a supplier profile." icon={<Receipt className="h-6 w-6" />} />
          )}
          {viewMode === 'cards' ? (
            <div className="grid gap-3 lg:grid-cols-2">
              {paymentRows.map((payment) => (
                <Card key={payment.id}>
                  <CardContent className="space-y-3 pt-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-mono font-semibold text-primary">{payment.reference}</p>
                          <Badge variant="success">{payment.status}</Badge>
                        </div>
                        <p className="truncate text-sm font-semibold">{payment.supplier_name ?? '—'}</p>
                      </div>
                      <p className="shrink-0 font-mono text-base font-extrabold text-success">{formatCurrency(payment.amount)}</p>
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-surface-sunken/60 px-3 py-2">
                      <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Date</p><p className="font-mono text-xs font-bold">{payment.payment_date ? formatDate(payment.payment_date) : '—'}</p></div>
                      <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Method</p><p className="font-mono text-xs font-bold">{payment.method ?? '—'}</p></div>
                      <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Receipt</p><p className="truncate font-mono text-xs font-bold">{payment.receipt_reference ?? '—'}</p></div>
                    </div>
                    {payment.notes && <p className="truncate text-xs text-muted-foreground">{payment.notes}</p>}
                    <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                      <span className="truncate font-mono text-[10px] text-muted-foreground">
                        {payment.bank_reference ? `Bank ref ${payment.bank_reference}` : `Recorded by ${payment.recorded_by_name ?? '—'}`}
                      </span>
                      <CardActions actions={[
                        { label: 'View receipt', icon: <Receipt className="h-3.5 w-3.5" />, onClick: () => navigate(`/suppliers/payments/${payment.id}`) },
                        { label: 'Supplier profile', icon: <ArrowUpRight className="h-3.5 w-3.5" />, onClick: () => navigate(`/suppliers/${payment.supplier_id}`) },
                      ]} />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
              <Table>
                <TableHeader><TableRow className="bg-surface-sunken/70">
                  <TableHead className="font-mono text-[10px] uppercase">Payment ref</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Supplier</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Date</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Amount</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Method</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Bank ref</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Receipt</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Status</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Actions</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {paymentRows.map((payment) => (
                    <TableRow key={payment.id} className="hover:bg-surface-sunken/40">
                      <TableCell className="whitespace-nowrap font-mono text-xs font-bold text-primary">{payment.reference}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs font-semibold">{payment.supplier_name ?? '—'}</TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{payment.payment_date ? formatDate(payment.payment_date) : '—'}</TableCell>
                      <TableCell className="text-right font-mono text-xs font-bold text-success">{formatCurrency(payment.amount)}</TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{payment.method ?? '—'}</TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{payment.bank_reference ?? '—'}</TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{payment.receipt_reference ?? '—'}</TableCell>
                      <TableCell><Badge variant="success">{payment.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        <CardActions iconOnly actions={[
                          { label: 'View receipt', icon: <Receipt className="h-3.5 w-3.5" />, onClick: () => navigate(`/suppliers/payments/${payment.id}`) },
                          { label: 'Supplier profile', icon: <ArrowUpRight className="h-3.5 w-3.5" />, onClick: () => navigate(`/suppliers/${payment.supplier_id}`) },
                        ]} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <Pagination
            page={payments.data?.meta.current_page ?? paymentsPage}
            lastPage={payments.data?.meta.last_page ?? 1}
            total={payments.data?.meta.total}
            totalLabel="payments"
            isFetching={payments.isFetching}
            onPageChange={setPaymentsPage}
          />
        </TabsContent>

        <TabsContent value="spreadsheet" className="pt-1">
          {(() => {
            const filtered = globalSheetRows
            const totalDebit = filtered.reduce((s, r) => s + Number(r.debit ?? 0), 0)
            const totalCredit = filtered.reduce((s, r) => s + Number(r.credit ?? 0), 0)
            const latestBySupplier = new Map<number, number>()
            for (const row of filtered) latestBySupplier.set(row.supplier_id, Number(row.balance ?? 0))
            const closingBalance = [...latestBySupplier.values()].reduce((s, v) => s + v, 0)

            return (
              <Card className="overflow-hidden border-primary/20 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
                <div className="h-1 bg-gradient-to-r from-primary via-info to-success" />
                <CardContent className="space-y-4 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
                        <Table2 className="h-5 w-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-semibold tracking-tight text-foreground">Spreadsheet</h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">Debit &amp; credit accounting table for all PO / Invoice and Payment / Receipt entries</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="text-right">
                        <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Balance due</p>
                        <p className={cn('mt-0.5 font-mono text-xl font-extrabold tracking-tight', closingBalance > 0 ? 'text-warning' : 'text-success')}>
                          {formatCurrency(closingBalance)}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={filtered.length === 0}
                          onClick={() => {
                            const lines = [
                              'Date / Time,Supplier,Reference,Description,Type,Debit,Credit,Balance',
                              ...filtered.map((r) => [
                                formatDateTime(r.created_at ?? r.date ?? ''),
                                r.supplier_name ?? '',
                                r.reference ?? '',
                                r.description ?? '',
                                r.type.replace(/_/g, ' '),
                                r.debit, r.credit, r.balance,
                              ].map((c) => {
                                const text = String(c ?? '')
                                return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
                              }).join(',')),
                              `TOTAL,,,,,${totalDebit},${totalCredit},${closingBalance}`,
                            ]
                            triggerDownload(
                              new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }),
                              `salesmgt-supplier-spreadsheet-${Date.now()}.csv`,
                            )
                            toast.success('Spreadsheet exported as CSV')
                          }}
                        >
                          <Download className="h-4 w-4" /> CSV
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
                    <div className="text-center"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Entries</p><p className="mt-0.5 font-mono text-sm font-bold text-foreground">{formatNumber(filtered.length)}</p></div>
                    <div className="text-center"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Total Debit (Dr)</p><p className="mt-0.5 font-mono text-sm font-bold text-warning">{formatCurrency(totalDebit)}</p></div>
                    <div className="text-center"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Total Credit (Cr)</p><p className="mt-0.5 font-mono text-sm font-bold text-success">{formatCurrency(totalCredit)}</p></div>
                  </div>

                  <div className="overflow-x-auto rounded-2xl border border-border/70">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-surface-sunken/70">
                          <TableHead className="w-10 font-mono text-[10px] uppercase tracking-wider">#</TableHead>
                          <TableHead className="whitespace-nowrap font-mono text-[10px] uppercase tracking-wider">Date / Time</TableHead>
                          <TableHead className="font-mono text-[10px] uppercase tracking-wider">Supplier</TableHead>
                          <TableHead className="font-mono text-[10px] uppercase tracking-wider">Reference</TableHead>
                          <TableHead className="font-mono text-[10px] uppercase tracking-wider">Description</TableHead>
                          <TableHead className="text-right font-mono text-[10px] uppercase tracking-wider">Debit (Dr)</TableHead>
                          <TableHead className="text-right font-mono text-[10px] uppercase tracking-wider">Credit (Cr)</TableHead>
                          <TableHead className="text-right font-mono text-[10px] uppercase tracking-wider">Balance</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filtered.length === 0 && (
                          <TableRow><TableCell colSpan={8} className="py-10 text-center text-xs text-muted-foreground">No supplier transactions in this view.</TableCell></TableRow>
                        )}
                        {filtered.map((row, index) => (
                          <TableRow key={`${row.supplier_id}-${row.id}`} className="hover:bg-surface-sunken/40">
                            <TableCell className="font-mono text-[10px] text-muted-foreground">{index + 1}</TableCell>
                            <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatDateTime(row.created_at ?? row.date ?? '')}</TableCell>
                            <TableCell className="whitespace-nowrap text-xs font-semibold text-foreground">{row.supplier_name}</TableCell>
                            <TableCell className="whitespace-nowrap font-mono text-[11px] font-semibold text-primary">{row.reference ?? row.type.replace(/_/g, ' ')}</TableCell>
                            <TableCell className="max-w-xs truncate text-xs text-muted-foreground">{row.description ?? '—'}</TableCell>
                            <TableCell className={cn('text-right font-mono text-xs font-bold', Number(row.debit) > 0 ? 'text-warning' : 'text-muted-foreground/40')}>
                              {Number(row.debit) > 0 ? formatCurrency(row.debit) : '—'}
                            </TableCell>
                            <TableCell className={cn('text-right font-mono text-xs font-bold', Number(row.credit) > 0 ? 'text-success' : 'text-muted-foreground/40')}>
                              {Number(row.credit) > 0 ? formatCurrency(row.credit) : '—'}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs font-bold text-foreground">{formatCurrency(row.balance)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                      {filtered.length > 0 && (
                        <tfoot>
                          <TableRow className="border-t-2 border-primary/30 bg-primary/5">
                            <TableCell colSpan={5} className="text-xs font-semibold uppercase tracking-wider">Totals</TableCell>
                            <TableCell className="text-right font-mono text-xs font-extrabold text-warning">{formatCurrency(totalDebit)}</TableCell>
                            <TableCell className="text-right font-mono text-xs font-extrabold text-success">{formatCurrency(totalCredit)}</TableCell>
                            <TableCell className={cn('text-right font-mono text-xs font-extrabold', closingBalance > 0 ? 'text-warning' : 'text-success')}>
                              {formatCurrency(closingBalance)}
                            </TableCell>
                          </TableRow>
                        </tfoot>
                      )}
                    </Table>
                  </div>
                </CardContent>
              </Card>
            )
          })()}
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
                  <strong className="block">POS / SALE Vault</strong>
                  <span className="text-xs text-muted-foreground">Stock lands directly in the POS / SALE vault on approval.</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPoDestination('store')}
                  className={cn(
                    'rounded-xl border p-3 text-left text-sm transition-colors',
                    poDestination === 'store' ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-accent',
                  )}
                >
                  <strong className="block">Store Vault</strong>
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
                Download the pre-filled template (all products, costs, expiry, branch and supplier auto-filled),
                enter quantities for the items you want, then upload it back. Blank quantity rows are skipped;
                rows sharing a reference become one PO.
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
                loading={products.isLoading}
                disabled={!products.data?.data.length}
                onClick={downloadPoTemplate}
              >
                <FileText className="h-3.5 w-3.5" /> Download pre-filled template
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
                <div className="flex flex-wrap items-center gap-2">
                  <CardActions inline actions={[poInvoice.actionFor(detailOrder)]} />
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
          {drawer?.kind === 'supplier-ledger' && (() => {
            const rows = ((drawerData.data as { data?: LedgerEntryView[] } | undefined)?.data ?? [])
            const debit = rows.reduce((sum, row) => sum + Number(row.debit ?? 0), 0)
            const credit = rows.reduce((sum, row) => sum + Number(row.credit ?? 0), 0)
            return (
              <div className="space-y-3">
                <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-3 py-2.5">
                  <div className="text-center"><p className="font-mono text-[9px] uppercase text-muted-foreground">Debit (Dr)</p><p className="mt-0.5 font-mono text-sm font-bold text-warning">{formatCurrency(debit)}</p></div>
                  <div className="text-center"><p className="font-mono text-[9px] uppercase text-muted-foreground">Credit (Cr)</p><p className="mt-0.5 font-mono text-sm font-bold text-success">{formatCurrency(credit)}</p></div>
                  <div className="text-center"><p className="font-mono text-[9px] uppercase text-muted-foreground">Balance due</p><p className="mt-0.5 font-mono text-sm font-bold text-foreground">{formatCurrency(rows[rows.length - 1]?.balance ?? 0)}</p></div>
                </div>
                {rows.length === 0 && <p className="text-sm text-muted-foreground">No ledger entries for this supplier.</p>}
                {rows.map((entry) => (
                  <LedgerEntryCard
                    key={entry.id}
                    entry={entry}
                    maxBalance={Math.max(...rows.map((row) => Number(row.balance ?? 0)), 1)}
                    onViewInvoice={entry.supplier_invoice_id ? () => { setDrawer(null); navigate(`/suppliers/invoices/${entry.supplier_invoice_id}`) } : undefined}
                    receiptAction={entry.supplier_payment_id ? {
                      label: 'View receipt',
                      onClick: () => { setDrawer(null); navigate(`/suppliers/payments/${entry.supplier_payment_id}`) },
                    } : null}
                  />
                ))}
              </div>
            )
          })()}
          {Boolean(drawerData.data) && drawer?.kind !== 'po-detail' && drawer?.kind !== 'supplier-pos' && drawer?.kind !== 'supplier-payments' && drawer?.kind !== 'supplier-ledger' && (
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
              {drawer?.kind === 'po-ledger' && ((drawerData.data as { data?: unknown[] }).data ?? []).map((entry: unknown, index: number) => {
                const row = entry as { reference?: string; type?: string; debit?: number; credit?: number; balance?: number; date?: string | null }
                const debit = Number(row.debit ?? 0)
                const credit = Number(row.credit ?? 0)
                return (
                  <div key={`ledger-${index}`} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs">
                    <span className="font-mono text-muted-foreground">{row.type} · {row.reference ?? '—'}</span>
                    <span className={cn('font-mono font-semibold', debit > 0 ? 'text-warning' : 'text-success')}>{formatCurrency(debit > 0 ? debit : credit)}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">Bal {formatCurrency(Number(row.balance ?? 0))}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">{row.date ? formatDateTime(row.date) : '—'}</span>
                  </div>
                )
              })}
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setDrawer(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
{poInvoice.dialog}
    </div>
  )
}

function SummaryHeader({
  icon, title, count, subtitle, accent, heroLabel, heroValue, heroTone, ribbon,
}: {
  icon: ReactNode
  title: string
  count: number
  subtitle: string
  accent: string
  heroLabel: string
  heroValue: string
  heroTone: string
  ribbon: Array<{ label: string; value: string }>
}) {
  return (
    <Card className="overflow-hidden shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
      <div className={cn('h-1 bg-gradient-to-r', accent)} />
      <CardContent className="space-y-5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">{icon}</div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                  {formatNumber(count)}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{heroLabel}</p>
            <p className={cn('mt-0.5 font-mono text-2xl font-extrabold tracking-tight', heroTone)}>{heroValue}</p>
          </div>
        </div>
        <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
          {ribbon.map((item) => (
            <div key={item.label} className="min-w-0 px-2 text-center">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{item.label}</p>
              <p className="mt-0.5 truncate font-mono text-sm font-bold text-foreground">{item.value}</p>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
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
  const risk = {
    expired: { rail: 'bg-destructive', tone: 'text-destructive', chip: 'bg-destructive/12 text-destructive' },
    critical: { rail: 'bg-destructive', tone: 'text-destructive', chip: 'bg-destructive/12 text-destructive' },
    near: { rail: 'bg-warning', tone: 'text-warning', chip: 'bg-warning/12 text-warning' },
    at_risk: { rail: 'bg-info', tone: 'text-info', chip: 'bg-info/12 text-info' },
    stable: { rail: 'bg-success', tone: 'text-success', chip: 'bg-success/12 text-success' },
  }[row.bucket]

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-surface-elevated shadow-[0_10px_30px_-20px_rgba(0,0,0,0.4)] transition-colors hover:border-primary/40">
      <div className={cn('absolute inset-y-0 left-0 w-1', risk.rail)} />
      <div className="space-y-3.5 p-4 pl-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold tracking-tight text-primary">{row.batch_number ?? '—'}</span>
            <span className={cn('rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase', risk.chip)}>
              {row.bucket.replace('_', ' ')}
            </span>
            {row.vault_label && <Badge variant="outline">{row.vault_label}</Badge>}
          </div>
          {row.po_reference && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-surface-sunken px-2 py-1 font-mono text-[10px] text-muted-foreground">
              <FileText className="h-3 w-3 text-primary" /> {row.po_reference}
            </span>
          )}
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{row.product_name}</p>
            <p className="font-mono text-[10px] text-muted-foreground">{row.sku} · {row.supplier_name ?? 'No supplier'}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">Batch value</p>
            <p className="mt-0.5 font-mono text-lg font-extrabold tracking-tight text-primary">{formatCurrency(row.value)}</p>
          </div>
        </div>

        <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 font-mono text-[10px]', risk.chip)}>
          <span className="flex items-center gap-1.5">
            <Clock3 className="h-3.5 w-3.5" />
            {row.expiry_date ? `Exp ${formatDate(row.expiry_date)} · ${dayLabel}` : dayLabel}
          </span>
          {row.freshness_expiry_date && <span className="opacity-90">Freshness {formatDate(row.freshness_expiry_date)}</span>}
        </div>

        <dl className="grid grid-cols-3 gap-2 rounded-xl border border-border/60 bg-surface-sunken/60 px-3 py-2.5">
          <div>
            <dt className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Available</dt>
            <dd className="mt-0.5 font-mono text-xs font-bold text-foreground">{formatNumber(row.quantity_available)}</dd>
          </div>
          <div>
            <dt className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Unit cost</dt>
            <dd className="mt-0.5 font-mono text-xs font-bold text-foreground">{formatCurrency(row.cost_price)}</dd>
          </div>
          <div>
            <dt className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Received</dt>
            <dd className="mt-0.5 font-mono text-xs font-bold text-foreground">{formatNumber(row.quantity_received)}</dd>
          </div>
        </dl>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
          <span className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
            <Calendar className="h-3 w-3" /> Stocked {row.stocked_at ? formatDate(row.stocked_at) : '—'} · {row.branch_name ?? '—'}
          </span>
          <CardActions actions={[{ label: 'Copy Batch No', icon: <Copy className="h-3.5 w-3.5" />, onClick: onCopy }]} />
        </div>
      </div>
    </div>
  )
}