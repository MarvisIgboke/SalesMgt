import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  Banknote,
  Boxes,
  CalendarRange,
  CreditCard,
  FileText,
  ImageIcon,
  Package,
  Printer,
  ReceiptText,
  Store,
  Truck,
  Wallet,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { suppliersApi, type SupplierReport } from '@/lib/api/endpoints/suppliers'
import {
  downloadAccountingImage,
  downloadAccountingPdf,
  supplierReportLines,
} from '@/features/accounting/accounting-document'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

type ViewMode = 'cards' | 'table'

function ViewSwitch({ value, onChange }: { value: ViewMode; onChange: (v: ViewMode) => void }) {
  return (
    <div className="inline-flex items-center rounded-xl border border-border/70 bg-background/80 p-1 shadow-sm backdrop-blur">
      <Button type="button" size="sm" variant={value === 'cards' ? 'default' : 'ghost'} className="h-8 rounded-lg px-3 text-xs" onClick={() => onChange('cards')}>Cards</Button>
      <Button type="button" size="sm" variant={value === 'table' ? 'default' : 'ghost'} className="h-8 rounded-lg px-3 text-xs" onClick={() => onChange('table')}>Table</Button>
    </div>
  )
}

function ReportStat({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  glow,
}: {
  label: string
  value: string
  hint?: string
  icon: typeof Truck
  tone: string
  glow: string
}) {
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-b from-surface-elevated to-background p-4 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-28px_rgba(0,0,0,0.55)]">
      <div className={cn('pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br to-transparent blur-2xl', glow)} />
      <div className="relative flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</span>
        <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl border border-border/60 bg-background/80 shadow-sm', tone)}><Icon className="h-4 w-4" /></span>
      </div>
      <p className={cn('relative mt-2 font-mono text-lg font-bold tracking-tight', tone)}>{value}</p>
      {hint ? <p className="relative mt-1 text-[10px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function SectionShell({
  title,
  description,
  icon: Icon,
  count,
  viewMode,
  onViewModeChange,
  children,
  className,
}: {
  title: string
  description: string
  icon: typeof Truck
  count: number
  viewMode: ViewMode
  onViewModeChange: (v: ViewMode) => void
  children: ReactNode
  className?: string
}) {
  return (
    <Card className={cn('overflow-hidden border-border/70 bg-gradient-to-b from-surface-elevated/80 to-background shadow-[0_12px_36px_-26px_rgba(0,0,0,0.45)]', className)}>
      <CardContent className="p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 text-primary"><Icon className="h-4 w-4" /></div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="truncate text-sm font-semibold tracking-tight text-foreground">{title}</h3>
                <Badge variant="secondary" className="font-mono text-[10px] tabular-nums">{count}</Badge>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{description}</p>
            </div>
          </div>
          <ViewSwitch value={viewMode} onChange={onViewModeChange} />
        </div>
        {children}
      </CardContent>
    </Card>
  )
}

const RecordCard = 'rounded-2xl border border-border/70 bg-gradient-to-b from-card to-surface-elevated/40 p-4 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/20 hover:shadow-[0_20px_40px_-28px_rgba(0,0,0,0.55)]'
const TableShell = 'overflow-x-auto rounded-xl border border-border/70 bg-card/90'
const TableHeadRow = 'bg-surface-sunken/70'

export function SupplierReportPage() {
  const branches = useAppStore((s) => s.branches)
  const [from, setFrom] = useState(() => new Date(Date.now() - 2592000000).toISOString().slice(0, 10))
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10))
  const [branch, setBranch] = useState('')

  const [suppliersView, setSuppliersView] = useState<ViewMode>('table')
  const [itemsView, setItemsView] = useState<ViewMode>('table')
  const [paymentsView, setPaymentsView] = useState<ViewMode>('cards')
  const [ordersView, setOrdersView] = useState<ViewMode>('table')

  const report = useQuery({
    queryKey: ['supplier-report', from, to, branch],
    queryFn: () => suppliersApi.report({
      from,
      to,
      branch_id: branch ? Number(branch) : undefined,
    }),
  })

  const data = report.data?.data
  const stats = useMemo(() => data?.stats, [data?.stats])

  const printReport = () => {
    const style = document.createElement('style')
    style.id = 'supplier-report-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .supplier-report-print, .supplier-report-print * { visibility: visible !important; }
        .supplier-report-print { position: absolute !important; left: 0; top: 0; width: 100%; font-family: system-ui, sans-serif; color: #111; }
        .supplier-report-print h2 { font-size: 16px; margin: 4px 0; }
        .supplier-report-print table { width: 100%; border-collapse: collapse; font-size: 9px; }
        .supplier-report-print th, .supplier-report-print td { border: 1px solid #ddd; padding: 4px 6px; text-align: left; }
        .supplier-report-print th { background: #f2f2f2; }
        @page { margin: 12mm; }
      }
    `
    document.head.appendChild(style)
    window.print()
    window.setTimeout(() => document.getElementById('supplier-report-print-style')?.remove(), 1000)
  }

  const exportImage = async (filename: string) => {
    if (!data) return
    try {
      await downloadAccountingImage(supplierReportLines(data), filename)
      toast.success('Report image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }

  const filename = `supplier-po-report-${from}-to-${to}`

  return (
    <div className="animate-fade-in space-y-5">
      <div className="relative overflow-hidden rounded-3xl border border-border/70 bg-gradient-to-br from-surface-elevated via-background to-surface-sunken/40 p-5 shadow-[0_20px_60px_-35px_rgba(0,0,0,0.45)] sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-10 left-1/3 h-32 w-32 rounded-full bg-info/10 blur-3xl" />
        <div className="relative">
          <PageHeader
            title="Suppliers / PO Report"
            description="Purchasing, payments, and payables intelligence across suppliers and purchase orders."
            className="mb-0"
          >
            {data && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
                <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(supplierReportLines(data), filename)}><FileText className="h-4 w-4" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => void exportImage(filename)}><ImageIcon className="h-4 w-4" /> Image</Button>
              </div>
            )}
          </PageHeader>

          <div className="mt-5 flex flex-wrap items-end gap-3 rounded-2xl border border-border/70 bg-background/70 p-3 shadow-sm backdrop-blur">
            <div className="grid gap-1"><Label className="text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">From</Label><Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="h-9 w-40" /></div>
            <div className="grid gap-1"><Label className="text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">To</Label><Input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="h-9 w-40" /></div>
            <div className="grid gap-1">
              <Label className="text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Branch</Label>
              <Select value={branch || 'all'} onValueChange={(value) => setBranch(value === 'all' ? '' : value)}>
                <SelectTrigger className="h-9 w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All branches</SelectItem>
                  {branches.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {data && (
              <div className="ml-auto flex items-center gap-2 text-[11px] text-muted-foreground">
                <CalendarRange className="h-3.5 w-3.5" />
                <span className="font-mono">{formatDate(data.from)} – {formatDate(data.to)}</span>
              </div>
            )}
          </div>

          {stats && (
            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
              <ReportStat label="Suppliers" value={formatNumber(stats.total_suppliers)} icon={Truck} tone="text-primary" glow="from-primary/20" />
              <ReportStat label="Purchase Orders" value={formatNumber(stats.total_po)} icon={ReceiptText} tone="text-info" glow="from-info/20" />
              <ReportStat label="Total Spend" value={formatCurrency(stats.total_spend)} icon={ArrowUpRight} tone="text-warning" glow="from-warning/20" />
              <ReportStat label="Payments" value={formatCurrency(stats.payments_value)} hint={`${formatNumber(stats.payments_count)} payment(s)`} icon={Banknote} tone="text-success" glow="from-success/20" />
              <ReportStat label="Payable" value={formatCurrency(stats.payable)} icon={Wallet} tone="text-destructive" glow="from-destructive/20" />
              <ReportStat label="Unpaid Invoices" value={formatCurrency(stats.unpaid_invoice_value)} hint={`${formatNumber(stats.unpaid_invoices)} invoice(s)`} icon={CreditCard} tone="text-warning" glow="from-warning/20" />
            </div>
          )}
        </div>
      </div>

      {report.isLoading && <LoadingState rows={6} />}
      {report.isError && <ErrorState error={report.error} onRetry={() => report.refetch()} />}
      {!report.isLoading && !report.isError && !data && (
        <EmptyState title="No report data" description="Adjust the date range or branch to load the supplier/PO report." icon={<FileText className="h-6 w-6" />} />
      )}

      {data && (
        <div className="supplier-report-print space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-surface-elevated/70 px-4 py-3 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2">
              <Store className="h-4 w-4 text-primary" />
              <span className="font-semibold text-foreground">{data.business_name}</span>
              <span>·</span>
              <span>{data.branch_name}</span>
            </div>
            <span className="font-mono text-[10px]">Generated {formatDateTime(data.generated_at)}</span>
          </div>

          <SectionShell title="Supplier summary" description="Spend, payments and outstanding balances per supplier" icon={Truck} count={data.suppliers.length} viewMode={suppliersView} onViewModeChange={setSuppliersView}>
            {data.suppliers.length === 0 ? (
              <EmptyState title="No suppliers" description="No supplier activity in this period." icon={<Truck className="h-6 w-6" />} />
            ) : suppliersView === 'cards' ? (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {data.suppliers.map((supplier) => (
                  <div key={supplier.id} className={RecordCard}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{supplier.name}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{supplier.description || 'Supplier'}</p>
                      </div>
                      <Badge variant={supplier.outstanding > 0 ? 'warning' : 'success'}>{supplier.outstanding > 0 ? 'Balance' : 'Clear'}</Badge>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">POs</p><p className="mt-1 font-mono font-semibold text-foreground">{formatNumber(supplier.po_count)}</p></div>
                      <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Spend</p><p className="mt-1 font-mono font-semibold text-foreground">{formatCurrency(supplier.spend)}</p></div>
                      <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Paid</p><p className="mt-1 font-mono font-semibold text-success">{formatCurrency(supplier.paid)}</p></div>
                      <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Balance</p><p className="mt-1 font-mono font-semibold text-warning">{formatCurrency(supplier.outstanding)}</p></div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={TableShell}>
                <Table>
                  <TableHeader><TableRow className={TableHeadRow}>
                    <TableHead>Supplier</TableHead><TableHead className="text-right">POs</TableHead>
                    <TableHead className="text-right">Spend</TableHead><TableHead className="text-right">Paid</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {data.suppliers.map((supplier) => (
                      <TableRow key={supplier.id} className="hover:bg-muted/20">
                        <TableCell>
                          <p className="font-medium text-foreground">{supplier.name}</p>
                          {supplier.description && <p className="text-xs text-muted-foreground">{supplier.description}</p>}
                        </TableCell>
                        <TableCell className="text-right font-mono">{supplier.po_count}</TableCell>
                        <TableCell className="text-right font-mono">{formatCurrency(supplier.spend)}</TableCell>
                        <TableCell className="text-right font-mono text-success">{formatCurrency(supplier.paid)}</TableCell>
                        <TableCell className="text-right font-mono font-bold text-warning">{formatCurrency(supplier.outstanding)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </SectionShell>

          <div className="grid gap-5 lg:grid-cols-2">
            <SectionShell title="Items supplied" description="Products received from purchase orders" icon={Boxes} count={data.items.length} viewMode={itemsView} onViewModeChange={setItemsView}>
              {data.items.length === 0 ? (
                <EmptyState title="No items" description="No products supplied in this period." icon={<Package className="h-6 w-6" />} />
              ) : itemsView === 'cards' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.items.map((item, index) => (
                    <div key={`${item.product}-${index}`} className={RecordCard}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">{item.product}</p>
                          {item.sku ? <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">SKU: {item.sku}</p> : null}
                        </div>
                        <Badge variant="outline" className="font-mono">{formatNumber(item.quantity)}</Badge>
                      </div>
                      <p className="mt-3 font-mono text-base font-bold text-foreground">{formatCurrency(item.value)}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className={TableShell}>
                  <Table>
                    <TableHeader><TableRow className={TableHeadRow}><TableHead>Product</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Value</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {data.items.map((item, index) => (
                        <TableRow key={`${item.product}-${index}`} className="hover:bg-muted/20">
                          <TableCell className="font-medium text-foreground">{item.product}{item.sku ? <span className="font-mono text-xs text-muted-foreground"> · {item.sku}</span> : null}</TableCell>
                          <TableCell className="text-right font-mono">{formatNumber(item.quantity)}</TableCell>
                          <TableCell className="text-right font-mono font-semibold">{formatCurrency(item.value)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </SectionShell>

            <SectionShell title="Payments by method" description="Supplier payment distribution" icon={CreditCard} count={data.payment_methods.length} viewMode={paymentsView} onViewModeChange={setPaymentsView}>
              {data.payment_methods.length === 0 ? (
                <EmptyState title="No payments" description="No supplier payments in this period." icon={<Banknote className="h-6 w-6" />} />
              ) : paymentsView === 'cards' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.payment_methods.map((method) => (
                    <div key={method.method} className={RecordCard}>
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="outline">{method.method}</Badge>
                        <span className="font-mono text-[10px] text-muted-foreground">{formatNumber(method.count)} payment(s)</span>
                      </div>
                      <p className="mt-3 font-mono text-lg font-bold text-success">{formatCurrency(method.value)}</p>
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-sunken">
                        <div className="h-full rounded-full bg-success" style={{ width: `${Math.min(100, stats && stats.payments_value > 0 ? (method.value / stats.payments_value) * 100 : 0)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className={TableShell}>
                  <Table>
                    <TableHeader><TableRow className={TableHeadRow}><TableHead>Method</TableHead><TableHead className="text-right">Payments</TableHead><TableHead className="text-right">Value</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {data.payment_methods.map((method) => (
                        <TableRow key={method.method} className="hover:bg-muted/20">
                          <TableCell><Badge variant="outline">{method.method}</Badge></TableCell>
                          <TableCell className="text-right font-mono">{formatNumber(method.count)}</TableCell>
                          <TableCell className="text-right font-mono font-semibold text-success">{formatCurrency(method.value)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </SectionShell>
          </div>

          <SectionShell title="Purchase orders" description="Issued POs, supplier and status" icon={ReceiptText} count={data.orders.length} viewMode={ordersView} onViewModeChange={setOrdersView}>
            {data.orders.length === 0 ? (
              <EmptyState title="No purchase orders" description="No POs issued in this period." icon={<ReceiptText className="h-6 w-6" />} />
            ) : ordersView === 'cards' ? (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {data.orders.map((order, index) => (
                  <div key={`${order.reference}-${index}`} className={RecordCard}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs font-semibold text-foreground">{order.reference}</p>
                        <p className="mt-1 truncate text-sm font-semibold text-foreground">{order.supplier ?? '—'}</p>
                      </div>
                      <Badge variant="outline">{order.status}</Badge>
                    </div>
                    <div className="mt-3 flex items-end justify-between gap-2">
                      <p className="font-mono text-[11px] text-muted-foreground">{order.date ? formatDate(order.date) : '—'}</p>
                      <p className="font-mono text-base font-bold text-foreground">{formatCurrency(order.total)}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={TableShell}>
                <Table>
                  <TableHeader><TableRow className={TableHeadRow}><TableHead>Reference</TableHead><TableHead>Supplier</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {data.orders.map((order, index) => (
                      <TableRow key={`${order.reference}-${index}`} className="hover:bg-muted/20">
                        <TableCell className="font-mono text-xs font-semibold text-foreground">{order.reference}</TableCell>
                        <TableCell className="text-foreground">{order.supplier ?? '—'}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{order.date ? formatDate(order.date) : '—'}</TableCell>
                        <TableCell><Badge variant="outline">{order.status}</Badge></TableCell>
                        <TableCell className="text-right font-mono font-bold text-foreground">{formatCurrency(order.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </SectionShell>
        </div>
      )}
    </div>
  )
}
