import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowUpRight,
  Banknote,
  Boxes,
  Building2,
  Calendar,
  Download,
  Edit3,
  Eye,
  FileText,
  Mail,
  MapPin,
  Package,
  Phone,
  Plus,
  Printer,
  Receipt,
  Save,
  Store,
  Table2,
  Wallet,
  X,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardActions, type CardAction } from '@/components/common/card-actions'
import { ViewSwitch } from '@/components/common/view-switch'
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
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { BarChart, ChartCard, type ChartDatum } from '@/components/charts/charts'
import { suppliersApi, type SupplierInput, type SupplierPurchase } from '@/lib/api/endpoints/suppliers'
import { supplierPayableApi, type SupplierPayment } from '@/lib/api/endpoints/supplier-payables'
import { purchasingApi } from '@/lib/api/endpoints/purchasing'
import { inventoryApi, type ExpiryBatch } from '@/lib/api/endpoints/inventory'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber, triggerDownload } from '@/lib/utils'
import { NewPoDialog } from '@/features/suppliers/new-po-dialog'
import { usePoInvoiceAction } from '@/features/suppliers/po-invoice-action'
import { usePaymentReceiptAction } from '@/features/suppliers/payment-receipt-action'
import { LedgerEntryCard } from '@/features/suppliers/ledger-entry-card'

export function SupplierProfilePage() {
  const { id } = useParams()
  const supplierId = Number(id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { canAny } = usePermissions()
  const canEdit = canAny('suppliers.create', 'purchases.create')

  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<SupplierInput | null>(null)
  const [selectedPo, setSelectedPo] = useState<SupplierPurchase | null>(null)
  const [poOpen, setPoOpen] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')

  const poInvoice = usePoInvoiceAction(supplierId, () => {
    void queryClient.invalidateQueries({ queryKey: ['supplier-profile', supplierId] })
  })
  const paymentReceipt = usePaymentReceiptAction(() => {
    void queryClient.invalidateQueries({ queryKey: ['supplier-profile', supplierId] })
  })

  const supplier = useQuery({
    queryKey: ['supplier-profile', supplierId],
    queryFn: () => suppliersApi.get(supplierId),
    enabled: Number.isFinite(supplierId) && supplierId > 0,
  })
  const purchases = useQuery({
    queryKey: ['supplier-profile', supplierId, 'purchases', from, to],
    queryFn: () => suppliersApi.purchases(supplierId, { per_page: 100, from: from || undefined, to: to || undefined }),
    enabled: supplierId > 0,
  })
  const payments = useQuery({
    queryKey: ['supplier-profile', supplierId, 'payments', from, to],
    queryFn: () => supplierPayableApi.payments({ supplier_id: supplierId, per_page: 100, from: from || undefined, to: to || undefined }),
    enabled: supplierId > 0,
  })
  const ledger = useQuery({
    queryKey: ['supplier-profile', supplierId, 'ledger', from, to],
    queryFn: () => supplierPayableApi.ledger(supplierId, { per_page: 100, from: from || undefined, to: to || undefined }),
    enabled: supplierId > 0,
  })
  const batches = useQuery({
    queryKey: ['supplier-profile', supplierId, 'batches'],
    queryFn: () => inventoryApi.batches({ supplier_id: supplierId, per_page: 100 }),
    enabled: supplierId > 0,
  })
  const payableSheet = useQuery({
    queryKey: ['supplier-profile', supplierId, 'payable-sheet', from, to],
    queryFn: () => supplierPayableApi.payableSheet(supplierId, { from: from || undefined, to: to || undefined }),
    enabled: supplierId > 0,
  })
  const poDetail = useQuery({
    queryKey: ['supplier-profile', supplierId, 'po-detail', selectedPo?.id],
    queryFn: () => purchasingApi.order(selectedPo!.id),
    enabled: selectedPo !== null,
  })

  const save = useMutation({
    mutationFn: () => suppliersApi.update(supplierId, currentForm),
    onSuccess: () => {
      toast.success('Supplier profile updated')
      setEditing(false); setForm(null)
      void queryClient.invalidateQueries({ queryKey: ['supplier-profile', supplierId] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] })
    },
    onError: (error) => toast.error('Could not save supplier', {
      description: error instanceof ApiError ? error.message : undefined,
    }),
  })

  if (supplier.isLoading) return <LoadingState rows={6} />
  if (supplier.isError || !supplier.data) {
    return <ErrorState error={supplier.error} onRetry={() => supplier.refetch()} />
  }

  const data = supplier.data.data
  const currentForm = form ?? {
    name: data.name,
    contact_name: data.contact_name ?? '',
    phone: data.phone ?? '',
    email: data.email ?? '',
    address: data.address ?? '',
    description: data.description ?? '',
  }

  const poRows = purchases.data?.data ?? []
  const payRows = payments.data?.data ?? []
  const ledgerRows = ledger.data?.data ?? []
  const batchRows = (batches.data?.data ?? []).filter((batch) =>
    (!from || (batch.stocked_at ?? '') >= from) && (!to || (batch.stocked_at ?? '') <= to))

  const totalPoAmount = poRows.reduce((sum, row) => sum + Number(row.total ?? 0), 0) || Number(data.total_purchases ?? 0)
  const totalPayments = payRows.filter((p) => p.status !== 'rejected').reduce((sum, row) => sum + Number(row.amount ?? 0), 0)
  const totalPayables = Number(data.outstanding_balance ?? 0)
  const totalBatchValue = batchRows.reduce((sum, row) => sum + Number(row.value ?? 0), 0)

  const spendChart: ChartDatum[] = (() => {
    const byMonth = new Map<string, number>()
    for (const po of poRows) {
      const label = po.created_at ? po.created_at.slice(0, 7) : '—'
      byMonth.set(label, (byMonth.get(label) ?? 0) + Number(po.total ?? 0))
    }
    return [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([label, value]) => ({ label, value }))
  })()

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader
        eyebrow="Supplier Relations"
        title={data.name}
        description="Complete supplier dossier · orders, invoices, payments, receipts, ledger and stock batches."
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={data.is_active ? 'active' : 'closed'} label={data.is_active ? 'Active' : 'Disabled'} />
          <Button variant="outline" size="sm" onClick={() => navigate('/suppliers')}>
            <ArrowLeft className="h-4 w-4" /> Suppliers
          </Button>
          {canAny('purchases.create') && (
            <Button size="sm" onClick={() => setPoOpen(true)}>
              <Plus className="h-4 w-4" /> New PO
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => navigate(`/suppliers/payables?supplier_id=${supplierId}`)}>
            <Wallet className="h-4 w-4" /> Payables
          </Button>
          {canEdit && (
            <Button size="sm" variant={editing ? 'secondary' : 'default'} onClick={() => { setEditing((v) => !v); setForm(null) }}>
              {editing ? <X className="h-4 w-4" /> : <Edit3 className="h-4 w-4" />} {editing ? 'Cancel edit' : 'Edit profile'}
            </Button>
          )}
        </div>
      </PageHeader>

      {/* Premium header hero */}
      <Card className="overflow-hidden border-primary/20 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
        <div className="h-1 bg-gradient-to-r from-primary via-info to-success" />
        <CardContent className="space-y-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex min-w-0 flex-1 items-start gap-4">
              <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary/25 to-info/15 text-primary ring-1 ring-primary/25">
                <Building2 className="h-8 w-8" />
              </div>
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl font-bold tracking-tight text-foreground">{data.name}</h2>
                  <Badge variant={data.is_active ? 'success' : 'outline'}>{data.is_active ? 'Active supplier' : 'Disabled'}</Badge>
                  <span className="font-mono text-[10px] text-muted-foreground">ID #{supplierId}</span>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
                  {data.contact_name && <span className="flex items-center gap-1.5"><Store className="h-3.5 w-3.5 text-primary" /> {data.contact_name}</span>}
                  {data.phone && <span className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5 text-primary" /> {data.phone}</span>}
                  {data.email && <span className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5 text-primary" /> {data.email}</span>}
                  {data.address && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-primary" /> {data.address}</span>}
                </div>
                {data.description && <p className="max-w-3xl text-xs text-foreground/80">{data.description}</p>}
                <p className="font-mono text-[10px] text-muted-foreground">
                  Onboarded {formatDateTime(data.created_at ?? '')} · Last order {data.last_order_at ? formatDate(data.last_order_at) : '—'}
                </p>
              </div>
            </div>
            <div className="shrink-0 rounded-2xl border border-warning/20 bg-warning/5 px-5 py-3 text-right">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Outstanding payable</p>
              <p className="mt-0.5 font-mono text-2xl font-extrabold tracking-tight text-warning">{formatCurrency(totalPayables)}</p>
              <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">Amount due to supplier</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatTile icon={Package} label="Total POs" value={formatNumber(poRows.length || (data.orders_count ?? 0))} tone="text-primary" />
            <StatTile icon={ArrowUpRight} label="PO Amount" value={formatCurrency(totalPoAmount)} tone="text-foreground" />
            <StatTile icon={FileText} label="Invoiced" value={formatCurrency(payableSheet.data?.data.totals.invoiced ?? totalPoAmount)} tone="text-info" />
            <StatTile icon={Banknote} label="Total Payments" value={formatCurrency(totalPayments)} tone="text-success" />
            <StatTile icon={Wallet} label="Total Payables" value={formatCurrency(totalPayables)} tone="text-warning" />
            <StatTile icon={Boxes} label="Stock Batches" value={formatNumber(batchRows.length)} sub={formatCurrency(totalBatchValue)} tone="text-primary" />
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border/80 bg-surface-elevated px-4 py-3 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.4)]">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-primary" />
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Date range</span>
        </div>
        <Input
          type="date"
          aria-label="From date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="h-9 w-40 text-xs"
        />
        <span className="text-xs text-muted-foreground">→</span>
        <Input
          type="date"
          aria-label="To date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="h-9 w-40 text-xs"
        />
        {(from || to) && (
          <Button variant="ghost" size="sm" onClick={() => { setFrom(''); setTo('') }}>
            <X className="h-3.5 w-3.5" /> Clear
          </Button>
        )}
        <div className="ml-auto flex items-center gap-3">
          <ViewSwitch value={viewMode} onChange={setViewMode} />
          <span className="font-mono text-[10px] text-muted-foreground">
            {from || to ? `Filtering ${from || 'start'} → ${to || 'today'}` : 'All supplier transactions'}
          </span>
        </div>
      </div>

      <Tabs defaultValue="overview">
        <div className="visible-x-scrollbar overflow-x-auto rounded-xl border border-border bg-surface-elevated px-2 pt-2">
          <TabsList className="w-max min-w-full justify-start">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="pos">Orders <TabCount value={poRows.length} /></TabsTrigger>
            <TabsTrigger value="payments">Payments <TabCount value={payRows.length} /></TabsTrigger>
            <TabsTrigger value="payables">Ledger &amp; Payable <TabCount value={ledgerRows.length} /></TabsTrigger>
            <TabsTrigger value="spreadsheet">Spreadsheet <TabCount value={ledgerRows.length} /></TabsTrigger>
            <TabsTrigger value="batches">Batches <TabCount value={batchRows.length} /></TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview" className="space-y-4 pt-1">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="overflow-hidden border-primary/20">
              <div className="h-1 bg-gradient-to-r from-primary to-info" />
              <CardContent className="space-y-4 p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><Store className="h-4 w-4 text-primary" /> Supplier profile details</h3>
                  {canEdit && !editing && (
                    <Button variant="ghost" size="sm" onClick={() => setEditing(true)}><Edit3 className="h-3.5 w-3.5" /> Edit</Button>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Name" value={currentForm.name} onChange={(v) => setForm({ ...currentForm, name: v })} disabled={!editing} />
                  <Field label="Contact person" value={currentForm.contact_name ?? ''} onChange={(v) => setForm({ ...currentForm, contact_name: v })} disabled={!editing} />
                  <Field label="Phone" value={currentForm.phone ?? ''} onChange={(v) => setForm({ ...currentForm, phone: v })} disabled={!editing} />
                  <Field label="Email" value={currentForm.email ?? ''} onChange={(v) => setForm({ ...currentForm, email: v })} disabled={!editing} />
                  <div className="grid gap-1.5 sm:col-span-2">
                    <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Address</Label>
                    <Input value={currentForm.address ?? ''} disabled={!editing} onChange={(e) => setForm({ ...currentForm, address: e.target.value })} />
                  </div>
                  <div className="grid gap-1.5 sm:col-span-2">
                    <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Description</Label>
                    <textarea
                      rows={3}
                      value={currentForm.description ?? ''}
                      disabled={!editing}
                      onChange={(e) => setForm({ ...currentForm, description: e.target.value })}
                      placeholder="Products supplied, categories, notes…"
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                    />
                  </div>
                </div>
                {editing && (
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => { setEditing(false); setForm(null) }}>Cancel</Button>
                    <Button size="sm" loading={save.isPending} disabled={!currentForm.name} onClick={() => save.mutate()}>
                      <Save className="h-3.5 w-3.5" /> Save changes
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="space-y-4">
              <ChartCard title="Purchase spend by month" subtitle={`${poRows.length} purchase orders`}>
                <BarChart data={spendChart} formatValue={formatCurrency} height={180} />
              </ChartCard>
              <Card>
                <CardContent className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4">
                  <QuickStat label="Invoiced" value={formatCurrency(payableSheet.data?.data.totals.invoiced ?? 0)} tone="text-info" />
                  <QuickStat label="Paid" value={formatCurrency(payableSheet.data?.data.totals.paid ?? 0)} tone="text-success" />
                  <QuickStat label="Batch value" value={formatCurrency(totalBatchValue)} tone="text-primary" />
                  <QuickStat label="PO → Invoice" value={`${payableSheet.data?.data.totals.invoice_count ?? 0}/${payableSheet.data?.data.totals.po_count ?? 0}`} tone="text-warning" />
                </CardContent>
              </Card>
            </div>
          </div>

          {viewMode === 'cards' ? (
            <div className="grid gap-4 lg:grid-cols-3">
              <RecentPanel title="Recent purchase orders" rows={poRows.slice(0, 4).map((po) => ({
                id: po.id, reference: po.reference, subtitle: `${formatDate(po.created_at ?? '')} · ${po.destination_label ?? 'POS / SALE Vault'}`,
                amount: po.total, tone: 'text-foreground',
              }))} onView={() => navigate('/suppliers/purchasing')} icon={<Package className="h-4 w-4 text-primary" />} />
              <RecentPanel title="Recent payments" rows={payRows.slice(0, 4).map((pay) => ({
                id: pay.id, reference: pay.reference, subtitle: `${formatDate(pay.payment_date ?? '')} · ${pay.method ?? 'payment'}`,
                amount: pay.amount, tone: 'text-success',
              }))} onView={() => navigate(`/suppliers/payables?supplier_id=${supplierId}`)} icon={<Banknote className="h-4 w-4 text-success" />} />
              <RecentPanel title="Recent ledger entries" rows={ledgerRows.slice(-4).reverse().map((row) => ({
                id: row.id, reference: row.reference ?? row.type, subtitle: `${formatDate(row.date ?? '')} · ${row.type.replace(/_/g, ' ')}`,
                amount: row.balance, tone: 'text-info',
              }))} onView={() => navigate(`/suppliers/payables?supplier_id=${supplierId}`)} icon={<FileText className="h-4 w-4 text-info" />} />
            </div>
          ) : (
            <Card className="overflow-hidden border-primary/20">
              <CardContent className="space-y-3 p-5">
                <h3 className="text-sm font-semibold">Recent transactions</h3>
                <LedgerTable
                  rows={ledgerRows.slice(-8).reverse()}
                  onViewInvoice={(id) => navigate(`/suppliers/invoices/${id}`)}
                  onViewReceipt={(id) => navigate(`/suppliers/payments/${id}`)}
                />
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="pos" className="pt-1">
          <SectionShell
            icon={<Package className="h-5 w-5" />} title="Purchase Orders" subtitle="1 PO → 1 Invoice · assigned to POS / SALE or Store vault"
            accent="from-primary via-info to-success"
            hero={{ label: 'Order value', value: formatCurrency(totalPoAmount), tone: 'text-primary' }}
            action={canAny('purchases.create') ? <Button size="sm" onClick={() => setPoOpen(true)}><Plus className="h-4 w-4" /> New PO</Button> : undefined}
            ribbon={[
              { label: 'Orders', value: formatNumber(poRows.length) },
              { label: 'Invoiced', value: formatNumber(poRows.filter((p) => p.invoice_id).length) },
              { label: 'Awaiting invoice', value: formatNumber(poRows.filter((p) => !p.invoice_id).length) },
            ]}
            empty="No purchase orders for this supplier."
            items={poRows}
            grid
            viewMode={viewMode}
            renderTable={() => <OrdersTable rows={poRows}
              onView={(po) => setSelectedPo(po)}
              invoiceActionFor={poInvoice.actionFor} />}
            render={(po) => <PoDetailCard key={po.id} po={po as SupplierPurchase}
              onView={() => setSelectedPo(po as SupplierPurchase)}
              invoiceAction={poInvoice.actionFor(po)} />}
          />
        </TabsContent>

        <TabsContent value="payments" className="pt-1">
          <SectionShell
            icon={<Banknote className="h-5 w-5" />} title="Payments" subtitle="1 Payment → 1 Receipt · applied to the supplier balance sheet"
            accent="from-success via-primary to-info"
            hero={{ label: 'Total payments', value: formatCurrency(totalPayments), tone: 'text-success' }}
            action={<Button size="sm" onClick={() => navigate(`/suppliers/payables?supplier_id=${supplierId}&new_payment=1`)}>
              <Banknote className="h-4 w-4" /> Record new payment
            </Button>}
            ribbon={[
              { label: 'Payments', value: formatNumber(payRows.length) },
              { label: 'Receipts', value: formatNumber(payRows.filter((p) => p.receipt_id).length) },
              { label: 'Pending', value: formatNumber(payRows.filter((p) => p.status === 'pending_approval').length) },
            ]}
            empty="No payments recorded for this supplier."
            items={payRows}
            grid
            viewMode={viewMode}
            renderTable={() => <PaymentsTable rows={payRows} actionFor={paymentReceipt.actionFor} />}
            render={(pay) => <PaymentDetailCard key={pay.id} payment={pay as SupplierPayment}
              receiptAction={paymentReceipt.actionFor(pay as SupplierPayment) ?? undefined} />}
          />
        </TabsContent>

        <TabsContent value="payables" className="pt-1">
          <Card className="overflow-hidden border-warning/20 shadow-[0_14px_40px_-28px_rgba(0,0,0,0.4)]">
            <div className="h-1 bg-gradient-to-r from-warning via-primary to-success" />
            <CardContent className="space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-warning/12 text-warning ring-1 ring-warning/20">
                    <Wallet className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold">Ledger &amp; Payable</h3>
                    <p className="font-mono text-[10px] text-muted-foreground">One balance sheet: PO / Invoice charges vs Payment / Receipt credits</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="text-right">
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Amount payable to supplier</p>
                    <p className="font-mono text-2xl font-extrabold text-warning">{formatCurrency(payableSheet.data?.data.totals.balance_due ?? totalPayables)}</p>
                  </div>
                  <Button size="sm" onClick={() => navigate(`/suppliers/payables?supplier_id=${supplierId}`)}>
                    <Banknote className="h-4 w-4" /> Record payment
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-border/70 bg-surface-sunken/60 p-4 md:grid-cols-4">
                <QuickStat label="Total POs" value={formatCurrency(payableSheet.data?.data.totals.po_total ?? totalPoAmount)} tone="text-foreground" />
                <QuickStat label="Invoiced (Dr)" value={formatCurrency(payableSheet.data?.data.totals.invoiced ?? 0)} tone="text-info" />
                <QuickStat label="Paid (Cr)" value={formatCurrency(payableSheet.data?.data.totals.paid ?? 0)} tone="text-success" />
                <QuickStat label="PO → Invoice" value={`${payableSheet.data?.data.totals.invoice_count ?? 0}/${payableSheet.data?.data.totals.po_count ?? 0}`} tone="text-primary" />
              </div>

              <div className="space-y-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Unified ledger · {payableSheet.data?.data.rows.length ?? 0} entries (Invoice / PO &amp; Payment / Receipt)
                </p>
                {(payableSheet.data?.data.rows.length ?? 0) === 0 && (
                  <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    No entries yet. Generate an invoice from a PO to start the ledger.
                  </p>
                )}
                {viewMode === 'table' ? (
                  <LedgerTable
                    rows={payableSheet.data?.data.rows ?? []}
                    onViewInvoice={(id) => navigate(`/suppliers/invoices/${id}`)}
                    onViewReceipt={(id) => navigate(`/suppliers/payments/${id}`)}
                  />
                ) : payableSheet.data?.data.rows.map((entry) => (
                  <LedgerEntryCard
                    key={entry.id}
                    entry={entry}
                    maxBalance={Math.max(...payableSheet.data.data.rows.map((row) => Number(row.balance ?? 0)), 1)}
                    onViewInvoice={entry.supplier_invoice_id
                      ? () => navigate(`/suppliers/invoices/${entry.supplier_invoice_id}`)
                      : undefined}
                    receiptAction={entry.supplier_payment_id
                      ? { label: 'View receipt', onClick: () => navigate(`/suppliers/payments/${entry.supplier_payment_id}`) }
                      : null}
                  />
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="spreadsheet" className="pt-1">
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
                    <p className="mt-0.5 text-xs text-muted-foreground">Debit &amp; credit accounting table · {data.name}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="text-right">
                    <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Closing balance</p>
                    <p className={cn('mt-0.5 font-mono text-xl font-extrabold tracking-tight', (payableSheet.data?.data.totals.balance_due ?? totalPayables) > 0 ? 'text-warning' : 'text-success')}>
                      {formatCurrency(payableSheet.data?.data.totals.balance_due ?? totalPayables)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={ledgerRows.length === 0}
                      onClick={() => {
                        const lines = [
                          'Date / Time,Reference,Description,Type,Debit,Credit,Balance',
                          ...ledgerRows.map((r) => [
                            formatDateTime(r.created_at ?? r.date ?? ''),
                            r.reference ?? '',
                            r.description ?? '',
                            r.type.replace(/_/g, ' '),
                            r.debit,
                            r.credit,
                            r.balance,
                          ].map((c) => {
                            const text = String(c ?? '')
                            return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
                          }).join(',')),
                          `TOTAL,,,,${ledgerRows.reduce((s, r) => s + Number(r.debit ?? 0), 0)},${ledgerRows.reduce((s, r) => s + Number(r.credit ?? 0), 0)},${payableSheet.data?.data.totals.balance_due ?? totalPayables}`,
                        ]
                        triggerDownload(
                          new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }),
                          `supplier-spreadsheet-${data.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`,
                        )
                        toast.success('Spreadsheet exported as CSV')
                      }}
                    >
                      <Download className="h-4 w-4" /> CSV
                    </Button>
                  </div>
                </div>
              </div>

              {viewMode === 'cards' ? (
                <div className="space-y-3">
                  {ledgerRows.length === 0 && (
                    <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">No supplier transactions yet.</p>
                  )}
                  {ledgerRows.map((entry) => (
                    <LedgerEntryCard
                      key={entry.id}
                      entry={entry}
                      maxBalance={Math.max(...ledgerRows.map((r) => Number(r.balance ?? 0)), 1)}
                      onViewInvoice={entry.supplier_invoice_id ? () => navigate(`/suppliers/invoices/${entry.supplier_invoice_id}`) : undefined}
                      receiptAction={entry.supplier_payment_id ? { label: 'View receipt', onClick: () => navigate(`/suppliers/payments/${entry.supplier_payment_id}`) } : null}
                    />
                  ))}
                </div>
              ) : (
              <div className="overflow-x-auto rounded-2xl border border-border/70">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-surface-sunken/70">
                      <TableHead className="w-12 font-mono text-[10px] uppercase tracking-wider">#</TableHead>
                      <TableHead className="font-mono text-[10px] uppercase tracking-wider">Date</TableHead>
                      <TableHead className="font-mono text-[10px] uppercase tracking-wider">Reference</TableHead>
                      <TableHead className="font-mono text-[10px] uppercase tracking-wider">Description</TableHead>
                      <TableHead className="text-right font-mono text-[10px] uppercase tracking-wider">Debit (Dr)</TableHead>
                      <TableHead className="text-right font-mono text-[10px] uppercase tracking-wider">Credit (Cr)</TableHead>
                      <TableHead className="text-right font-mono text-[10px] uppercase tracking-wider">Balance</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ledgerRows.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={7} className="py-10 text-center text-xs text-muted-foreground">
                          No supplier transactions yet. Generate an invoice from a PO to start the spreadsheet.
                        </TableCell>
                      </TableRow>
                    )}
                    {ledgerRows.map((row, index) => (
                      <TableRow key={row.id} className="hover:bg-surface-sunken/40">
                        <TableCell className="font-mono text-[10px] text-muted-foreground">{index + 1}</TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatDateTime(row.created_at ?? row.date ?? '')}</TableCell>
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
                  {ledgerRows.length > 0 && (
                    <tfoot>
                      <TableRow className="border-t-2 border-primary/30 bg-primary/5">
                        <TableCell colSpan={4} className="text-xs font-semibold uppercase tracking-wider text-foreground">Totals</TableCell>
                        <TableCell className="text-right font-mono text-xs font-extrabold text-warning">
                          {formatCurrency(ledgerRows.reduce((s, r) => s + Number(r.debit ?? 0), 0))}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs font-extrabold text-success">
                          {formatCurrency(ledgerRows.reduce((s, r) => s + Number(r.credit ?? 0), 0))}
                        </TableCell>
                        <TableCell className={cn('text-right font-mono text-xs font-extrabold', (payableSheet.data?.data.totals.balance_due ?? totalPayables) > 0 ? 'text-warning' : 'text-success')}>
                          {formatCurrency(payableSheet.data?.data.totals.balance_due ?? totalPayables)}
                        </TableCell>
                      </TableRow>
                    </tfoot>
                  )}
                </Table>
              </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="batches" className="pt-1">
          <SectionShell
            icon={<Boxes className="h-5 w-5" />} title="Batches" subtitle="PO-generated stock batches supplied by this vendor"
            accent="from-primary via-info to-success"
            hero={{ label: 'Batch value', value: formatCurrency(totalBatchValue), tone: 'text-primary' }}
            ribbon={[
              { label: 'Batches', value: formatNumber(batchRows.length) },
              { label: 'Units', value: formatNumber(batchRows.reduce((s, b) => s + Number(b.quantity_available ?? 0), 0)) },
              { label: 'At risk', value: formatNumber(batchRows.filter((b) => ['expired', 'critical', 'near'].includes(b.bucket)).length) },
            ]}
            empty="No stock batches linked to this supplier."
            items={batchRows}
            grid
            viewMode={viewMode}
            renderTable={() => <BatchesTable rows={batchRows} />}
            render={(batch) => <BatchDetailCard key={batch.id} batch={batch as ExpiryBatch} />}
          />
        </TabsContent>
      </Tabs>

      {/* PO line items dialog */}
      <Dialog open={selectedPo !== null} onOpenChange={(open) => !open && setSelectedPo(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Purchase order · {selectedPo?.reference}</DialogTitle>
            <DialogDescription>Line items, batch numbers and expiry / freshness details.</DialogDescription>
          </DialogHeader>
          {poDetail.isLoading && <LoadingState rows={3} />}
          {poDetail.data?.data && (
            <>
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-surface-sunken/60 p-3 text-xs">
                <StatusBadge status={poDetail.data.data.status} />
                <Badge variant="outline">{poDetail.data.data.destination_label ?? 'POS / SALE Vault'}</Badge>
                <span className="font-mono text-muted-foreground">Total {formatCurrency(poDetail.data.data.total)}</span>
                <span className="font-mono text-muted-foreground">Created {formatDateTime(poDetail.data.data.created_at ?? '')}</span>
              </div>
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Item</TableHead><TableHead>Batch No</TableHead><TableHead>Expiry / Freshness</TableHead>
                  <TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Unit cost</TableHead><TableHead className="text-right">Total</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {(poDetail.data.data.items ?? []).map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">{item.product_name ?? `Product #${item.product_id}`}</TableCell>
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
                </TableBody>
              </Table>
            </>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedPo(null)}>Close</Button>
            {selectedPo && <CardActions inline actions={[poInvoice.actionFor(selectedPo)]} />}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <NewPoDialog
        open={poOpen}
        onOpenChange={setPoOpen}
        supplierId={supplierId}
        supplierName={data.name}
      />
      {poInvoice.dialog}
    </div>
  )
}

/* ---------- Shared premium blocks ---------- */

function TabCount({ value }: { value: number }) {
  return <span className="ml-1.5 rounded-full bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{formatNumber(value)}</span>
}

function StatTile({ icon: Icon, label, value, sub, tone }: {
  icon: typeof Package
  label: string
  value: string
  sub?: string
  tone: string
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-surface-elevated p-3.5 shadow-[0_10px_30px_-22px_rgba(0,0,0,0.4)]">
      <div className="pointer-events-none absolute -bottom-4 -right-4 h-14 w-14 rounded-full bg-primary/10 blur-lg" />
      <div className="flex items-center justify-between">
        <p className="font-mono text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
        <Icon className="h-4 w-4 text-primary" />
      </div>
      <p className={cn('mt-2 truncate font-mono text-lg font-extrabold tracking-tight', tone)}>{value}</p>
      {sub && <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{sub}</p>}
    </div>
  )
}

function QuickStat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div>
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone)}>{value}</p>
    </div>
  )
}

function Field({ label, value, onChange, disabled }: {
  label: string
  value: string
  onChange: (value: string) => void
  disabled: boolean
}) {
  return (
    <div className="grid gap-1.5">
      <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</Label>
      <Input value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

function SectionShell<T>({
  icon, title, subtitle, accent, hero, ribbon, action, empty, items, grid, render, viewMode, renderTable,
}: {
  icon: ReactNode
  title: string
  subtitle: string
  accent: string
  hero: { label: string; value: string; tone: string }
  ribbon: Array<{ label: string; value: string }>
  action?: ReactNode
  empty: string
  items: T[]
  grid?: boolean
  render: (item: T) => ReactNode
  viewMode?: 'cards' | 'table'
  renderTable?: () => ReactNode
}) {
  return (
    <Card className="overflow-hidden border-primary/20 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
      <div className={cn('h-1 bg-gradient-to-r', accent)} />
      <CardContent className="space-y-5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">{icon}</div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                  {formatNumber(items.length)}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-right">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{hero.label}</p>
              <p className={cn('mt-0.5 font-mono text-xl font-extrabold tracking-tight', hero.tone)}>{hero.value}</p>
            </div>
            {action}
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

        {items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface-sunken/40 py-6 text-center text-xs text-muted-foreground">{empty}</div>
        ) : viewMode === 'table' && renderTable ? (
          renderTable()
        ) : (
          <div className={grid ? 'grid gap-3.5 md:grid-cols-2' : 'space-y-3'}>
            {items.map(render)}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function PremiumCard({ rail, children }: { rail: string; children: ReactNode }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-surface-elevated shadow-[0_10px_30px_-20px_rgba(0,0,0,0.4)] transition-colors hover:border-primary/40">
      <div className={cn('absolute inset-y-0 left-0 w-1', rail)} />
      <div className="space-y-3.5 p-4 pl-5">{children}</div>
    </div>
  )
}

function StatStrip({ items }: { items: Array<{ label: string; value: string; tone?: string }> }) {
  return (
    <dl className="grid grid-cols-3 gap-2 rounded-xl border border-border/60 bg-surface-sunken/60 px-3 py-2.5">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{item.label}</dt>
          <dd className={cn('mt-0.5 truncate font-mono text-xs font-bold', item.tone ?? 'text-foreground')}>{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function FooterLine({ left, actions }: { left: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
      <div className="font-mono text-[10px] text-muted-foreground">{left}</div>
      {actions}
    </div>
  )
}

/* ---------- Tab cards ---------- */

function PoDetailCard({
  po, onView, invoiceAction,
}: {
  po: SupplierPurchase
  onView: () => void
  invoiceAction?: CardAction
}) {
  return (
    <PremiumCard rail="bg-primary">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-bold text-primary">{po.reference}</span>
          <StatusBadge status={po.status} />
        </div>
        <span className="inline-flex items-center gap-1 rounded-lg bg-surface-sunken px-2 py-1 font-mono text-[10px] text-muted-foreground">
          <Package className="h-3 w-3 text-primary" /> Purchase order
        </span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">Created</p>
          <p className="mt-0.5 font-mono text-xs font-semibold text-foreground">{formatDateTime(po.created_at ?? '')}</p>
        </div>
        <div className="text-right">
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">PO amount</p>
          <p className="mt-0.5 font-mono text-xl font-extrabold tracking-tight text-foreground">{formatCurrency(po.total)}</p>
        </div>
      </div>
      <StatStrip items={[
        { label: 'Vault', value: po.destination_label ?? (po.destination === 'store' ? 'Store Vault' : 'POS / SALE Vault') },
        { label: 'Expected', value: po.expected_at ? formatDate(po.expected_at) : '—' },
        { label: 'Invoice', value: po.invoice_reference ?? 'Not generated', tone: po.invoice_id ? 'text-success' : 'text-warning' },
      ]} />
      <FooterLine
        left={<span className="flex items-center gap-1"><Calendar className="h-3 w-3" /> {formatDate(po.created_at ?? '')} · {po.status.replace(/_/g, ' ')}</span>}
        actions={<CardActions actions={[
          ...(invoiceAction ? [invoiceAction] : []),
          { label: 'View items', icon: <Eye className="h-3.5 w-3.5" />, onClick: onView },
        ]} />}
      />
    </PremiumCard>
  )
}

function PaymentDetailCard({ payment, receiptAction }: {
  payment: SupplierPayment
  receiptAction?: CardAction
}) {
  return (
    <PremiumCard rail="bg-success">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-bold text-primary">{payment.reference}</span>
          <StatusBadge status={payment.status ?? 'confirmed'} />
        </div>
        {payment.method && (
          <span className="inline-flex items-center gap-1 rounded-lg bg-surface-sunken px-2 py-1 font-mono text-[10px] uppercase text-muted-foreground">
            <Banknote className="h-3 w-3 text-success" /> {payment.method.replace(/_/g, ' ')}
          </span>
        )}
      </div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">Payment date</p>
          <p className="mt-0.5 font-mono text-xs font-semibold text-foreground">{formatDate(payment.payment_date ?? '')}</p>
        </div>
        <div className="text-right">
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">Amount</p>
          <p className="mt-0.5 font-mono text-xl font-extrabold tracking-tight text-success">{formatCurrency(payment.amount)}</p>
        </div>
      </div>
      <StatStrip items={[
        { label: 'Receipt', value: payment.receipt_reference ?? (payment.receipt_id ? `#${payment.receipt_id}` : 'Not generated'), tone: payment.receipt_id ? 'text-success' : 'text-warning' },
        { label: 'Method', value: (payment.method ?? '—').replace(/_/g, ' ') },
        { label: 'Document', value: payment.attachment_path ? 'Attached' : '—', tone: payment.attachment_path ? 'text-primary' : undefined },
      ]} />
      <FooterLine
        left={payment.notes || (payment.bank_reference ? `Bank ref ${payment.bank_reference}` : 'Payment to supplier')}
        actions={receiptAction ? <CardActions actions={[receiptAction]} /> : undefined}
      />
    </PremiumCard>
  )
}

function BatchDetailCard({ batch }: { batch: ExpiryBatch }) {
  const days = batch.days_remaining
  const label = days === null ? 'No expiry' : days < 0 ? `Expired ${Math.abs(days)}d ago` : days === 0 ? 'Expires today' : `${days}d left`
  const tone = ['expired', 'critical'].includes(batch.bucket)
    ? { rail: 'bg-destructive', chip: 'bg-destructive/12 text-destructive' }
    : batch.bucket === 'near'
      ? { rail: 'bg-warning', chip: 'bg-warning/12 text-warning' }
      : batch.bucket === 'at_risk'
        ? { rail: 'bg-info', chip: 'bg-info/12 text-info' }
        : { rail: 'bg-success', chip: 'bg-success/12 text-success' }
  return (
    <PremiumCard rail={tone.rail}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-bold text-primary">{batch.batch_number ?? '—'}</span>
          <span className={cn('rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase', tone.chip)}>{batch.bucket.replace('_', ' ')}</span>
        </div>
        <Badge variant="outline">{batch.vault_label ?? batch.vault}</Badge>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{batch.product_name}</p>
          <p className="font-mono text-[10px] text-muted-foreground">{batch.sku} · {batch.branch_name ?? '—'}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">Batch value</p>
          <p className="mt-0.5 font-mono text-lg font-extrabold tracking-tight text-primary">{formatCurrency(batch.value)}</p>
        </div>
      </div>
      <div className={cn('flex items-center gap-1.5 rounded-xl px-3 py-2 font-mono text-[10px]', tone.chip)}>
        <Calendar className="h-3.5 w-3.5" /> {batch.expiry_date ? `Exp ${formatDate(batch.expiry_date)} · ${label}` : label}
        {batch.freshness_expiry_date ? ` · Freshness ${formatDate(batch.freshness_expiry_date)}` : ''}
      </div>
      <StatStrip items={[
        { label: 'Available', value: formatNumber(batch.quantity_available) },
        { label: 'Unit cost', value: formatCurrency(batch.cost_price) },
        { label: 'Received', value: formatNumber(batch.quantity_received) },
      ]} />
      <FooterLine left={<span className="flex items-center gap-1"><Calendar className="h-3 w-3" /> Stocked {formatDate(batch.stocked_at ?? '')}</span>} />
    </PremiumCard>
  )
}

function OrdersTable({ rows, onView, invoiceActionFor }: {
  rows: SupplierPurchase[]
  onView: (po: SupplierPurchase) => void
  invoiceActionFor: (po: SupplierPurchase) => CardAction
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
      <Table>
        <TableHeader><TableRow className="bg-surface-sunken/70">
          <TableHead className="font-mono text-[10px] uppercase">PO Ref</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Vault</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Status</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Invoice</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Expected</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Amount</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Actions</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {rows.map((po) => (
            <TableRow key={po.id} className="hover:bg-surface-sunken/40">
              <TableCell className="whitespace-nowrap font-mono text-xs font-bold text-primary">{po.reference}</TableCell>
              <TableCell className="whitespace-nowrap text-xs">{po.destination_label ?? (po.destination === 'store' ? 'Store Vault' : 'POS / SALE Vault')}</TableCell>
              <TableCell><StatusBadge status={po.status} /></TableCell>
              <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{po.invoice_reference ?? 'Not generated'}</TableCell>
              <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{po.expected_at ? formatDate(po.expected_at) : '—'}</TableCell>
              <TableCell className="text-right font-mono text-xs font-bold">{formatCurrency(po.total)}</TableCell>
              <TableCell className="text-right">
                <CardActions iconOnly actions={[
                  invoiceActionFor(po),
                  { label: 'View items', icon: <Eye className="h-3.5 w-3.5" />, onClick: () => onView(po) },
                ]} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function PaymentsTable({ rows, actionFor }: {
  rows: SupplierPayment[]
  actionFor: (payment: SupplierPayment) => CardAction | null
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
      <Table>
        <TableHeader><TableRow className="bg-surface-sunken/70">
          <TableHead className="font-mono text-[10px] uppercase">Reference</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Date</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Method</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Status</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Receipt</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Document</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Amount</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Actions</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {rows.map((pay) => {
            const action = actionFor(pay)
            return (
              <TableRow key={pay.id} className="hover:bg-surface-sunken/40">
                <TableCell className="whitespace-nowrap font-mono text-xs font-bold text-primary">{pay.reference}</TableCell>
                <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatDate(pay.payment_date ?? '')}</TableCell>
                <TableCell className="text-xs">{(pay.method ?? '—').replace(/_/g, ' ')}</TableCell>
                <TableCell><StatusBadge status={pay.status ?? 'confirmed'} /></TableCell>
                <TableCell className="whitespace-nowrap font-mono text-[10px] text-success">{pay.receipt_reference ?? '—'}</TableCell>
                <TableCell className="text-xs">{pay.attachment_path ? 'Attached' : '—'}</TableCell>
                <TableCell className="text-right font-mono text-xs font-bold text-success">{formatCurrency(pay.amount)}</TableCell>
                <TableCell className="text-right">{action ? <CardActions iconOnly actions={[action]} /> : '—'}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

function BatchesTable({ rows }: { rows: ExpiryBatch[] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
      <Table>
        <TableHeader><TableRow className="bg-surface-sunken/70">
          <TableHead className="font-mono text-[10px] uppercase">Batch No</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Product / SKU</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Vault</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Qty</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Unit cost</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Value</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Expiry / Freshness</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Status</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Stocked</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {rows.map((batch) => (
            <TableRow key={batch.id} className="hover:bg-surface-sunken/40">
              <TableCell className="whitespace-nowrap font-mono text-xs font-bold text-primary">{batch.batch_number ?? '—'}</TableCell>
              <TableCell className="text-xs">{batch.product_name} <span className="font-mono text-[10px] text-muted-foreground">· {batch.sku}</span></TableCell>
              <TableCell className="whitespace-nowrap text-xs">{batch.vault_label ?? batch.vault}</TableCell>
              <TableCell className="text-right font-mono text-xs font-bold">{formatNumber(batch.quantity_available)}</TableCell>
              <TableCell className="text-right font-mono text-xs">{formatCurrency(batch.cost_price)}</TableCell>
              <TableCell className="text-right font-mono text-xs font-bold text-primary">{formatCurrency(batch.value)}</TableCell>
              <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">
                {batch.expiry_date ? `Exp ${formatDate(batch.expiry_date)}` : 'No expiry'}
                {batch.freshness_expiry_date ? ` · Fresh ${formatDate(batch.freshness_expiry_date)}` : ''}
              </TableCell>
              <TableCell><Badge variant={['expired', 'critical'].includes(batch.bucket) ? 'destructive' : batch.bucket === 'near' ? 'warning' : 'success'}>{batch.bucket.replace('_', ' ')}</Badge></TableCell>
              <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatDate(batch.stocked_at ?? '')}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function LedgerTable({ rows, onViewInvoice, onViewReceipt }: {
  rows: Array<{
    id: number
    date?: string | null
    created_at?: string | null
    type: string
    reference?: string | null
    description?: string | null
    debit: number
    credit: number
    balance: number
    supplier_invoice_id?: number | null
    supplier_payment_id?: number | null
  }>
  onViewInvoice?: (id: number) => void
  onViewReceipt?: (id: number) => void
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
      <Table>
        <TableHeader><TableRow className="bg-surface-sunken/70">
          <TableHead className="font-mono text-[10px] uppercase">Date / Time</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Type</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Reference</TableHead>
          <TableHead className="font-mono text-[10px] uppercase">Description</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Debit (Dr)</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Credit (Cr)</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Balance</TableHead>
          <TableHead className="text-right font-mono text-[10px] uppercase">Actions</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {rows.map((entry) => (
            <TableRow key={entry.id} className="hover:bg-surface-sunken/40">
              <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatDateTime(entry.created_at ?? entry.date ?? '')}</TableCell>
              <TableCell><Badge variant={Number(entry.debit) > 0 ? 'warning' : 'success'}>{entry.type.replace(/_/g, ' ')}</Badge></TableCell>
              <TableCell className="whitespace-nowrap font-mono text-[11px] font-semibold text-primary">{entry.reference ?? '—'}</TableCell>
              <TableCell className="max-w-xs truncate text-xs text-muted-foreground">{entry.description ?? '—'}</TableCell>
              <TableCell className={cn('text-right font-mono text-xs font-bold', Number(entry.debit) > 0 ? 'text-warning' : 'text-muted-foreground/40')}>
                {Number(entry.debit) > 0 ? formatCurrency(entry.debit) : '—'}
              </TableCell>
              <TableCell className={cn('text-right font-mono text-xs font-bold', Number(entry.credit) > 0 ? 'text-success' : 'text-muted-foreground/40')}>
                {Number(entry.credit) > 0 ? formatCurrency(entry.credit) : '—'}
              </TableCell>
              <TableCell className="text-right font-mono text-xs font-bold text-foreground">{formatCurrency(entry.balance)}</TableCell>
              <TableCell className="text-right">
                <CardActions iconOnly actions={[
                  ...(entry.supplier_invoice_id && onViewInvoice ? [{
                    label: 'View invoice', icon: <Eye className="h-3.5 w-3.5" />,
                    onClick: () => onViewInvoice(entry.supplier_invoice_id!),
                  }] : []),
                  ...(entry.supplier_payment_id && onViewReceipt ? [{
                    label: 'View receipt', icon: <Receipt className="h-3.5 w-3.5" />,
                    onClick: () => onViewReceipt(entry.supplier_payment_id!),
                  }] : []),
                ]} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function RecentPanel({ title, rows, onView, icon }: {
  title: string
  rows: Array<{ id: number; reference: string; subtitle: string; amount: number; tone: string }>
  onView: () => void
  icon: ReactNode
}) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="space-y-3 p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">{icon} {title}</h3>
          <Button variant="ghost" size="sm" onClick={onView}>View all</Button>
        </div>
        {rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">No records yet.</p>
        ) : (
          <div className="space-y-2">
            {rows.map((row) => (
              <div key={row.id} className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface-sunken/50 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-bold text-primary">{row.reference}</p>
                  <p className="truncate font-mono text-[10px] text-muted-foreground">{row.subtitle}</p>
                </div>
                <span className={cn('shrink-0 font-mono text-xs font-bold', row.tone)}>{formatCurrency(row.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
