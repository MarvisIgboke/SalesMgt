import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileText, ImageIcon, Printer } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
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
import { suppliersApi } from '@/lib/api/endpoints/suppliers'
import {
  downloadAccountingImage,
  downloadAccountingPdf,
  supplierReportLines,
} from '@/features/accounting/accounting-document'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

export function SupplierReportPage() {
  const branches = useAppStore((s) => s.branches)
  const [from, setFrom] = useState(() => new Date(Date.now() - 2592000000).toISOString().slice(0, 10))
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10))
  const [branch, setBranch] = useState('')

  const report = useQuery({
    queryKey: ['supplier-report', from, to, branch],
    queryFn: () => suppliersApi.report({
      from,
      to,
      branch_id: branch ? Number(branch) : undefined,
    }),
  })

  const data = report.data?.data

  const printReport = () => {
    const style = document.createElement('style')
    style.id = 'supplier-report-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .supplier-report-print, .supplier-report-print * { visibility: visible !important; }
        .supplier-report-print { position: absolute !important; left: 0; top: 0; width: 100%; }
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
    <div className="animate-fade-in space-y-4">
      <PageHeader title="Suppliers / PO Report" description="Date-ranged purchasing, payments and payables report.">
        {data && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
            <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(supplierReportLines(data), filename)}><FileText className="h-4 w-4" /> PDF</Button>
            <Button variant="outline" size="sm" onClick={() => void exportImage(filename)}><ImageIcon className="h-4 w-4" /> Image</Button>
          </div>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface-elevated p-3">
        <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">From</Label><Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="h-9 w-40" /></div>
        <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">To</Label><Input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="h-9 w-40" /></div>
        <div className="grid gap-1.5">
          <Label className="text-[10px] uppercase text-muted-foreground">Branch</Label>
          <Select value={branch || 'all'} onValueChange={(value) => setBranch(value === 'all' ? '' : value)}>
            <SelectTrigger className="h-9 w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All branches</SelectItem>
              {branches.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {report.isLoading && <LoadingState rows={6} />}
      {report.isError && <ErrorState error={report.error} onRetry={() => report.refetch()} />}
      {data && (
        <div className="supplier-report-print space-y-4">
          <Card>
            <CardContent className="space-y-1 pt-5 text-center">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-primary">{data.business_name}</p>
              <h2 className="text-xl font-black tracking-tight text-foreground">{data.title}</h2>
              <p className="text-sm text-muted-foreground">{data.branch_name}</p>
              <p className="font-mono text-xs text-muted-foreground">{formatDate(data.from)} — {formatDate(data.to)}</p>
              <p className="font-mono text-[10px] text-muted-foreground">Generated {formatDateTime(data.generated_at)}</p>
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <ReportStat label="Total suppliers" value={formatNumber(data.stats.total_suppliers)} />
            <ReportStat label="Total POs" value={formatNumber(data.stats.total_po)} />
            <ReportStat label="Total spend" value={formatCurrency(data.stats.total_spend)} />
            <ReportStat label="Payments" value={`${formatNumber(data.stats.payments_count)} · ${formatCurrency(data.stats.payments_value)}`} />
            <ReportStat label="Payable" value={formatCurrency(data.stats.payable)} />
            <ReportStat label="Unpaid invoices" value={`${formatNumber(data.stats.unpaid_invoices)} · ${formatCurrency(data.stats.unpaid_invoice_value)}`} />
          </div>

          <Card>
            <CardContent className="px-0 pt-4">
              <h3 className="px-4 pb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Supplier summary</h3>
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Supplier</TableHead><TableHead className="text-right">POs</TableHead>
                  <TableHead className="text-right">Spend</TableHead><TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {data.suppliers.length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">No suppliers in this period.</TableCell></TableRow>}
                  {data.suppliers.map((supplier) => (
                    <TableRow key={supplier.id}>
                      <TableCell>
                        <p className="font-medium">{supplier.name}</p>
                        {supplier.description && <p className="text-xs text-muted-foreground">{supplier.description}</p>}
                      </TableCell>
                      <TableCell className="text-right font-mono">{supplier.po_count}</TableCell>
                      <TableCell className="text-right font-mono">{formatCurrency(supplier.spend)}</TableCell>
                      <TableCell className="text-right font-mono">{formatCurrency(supplier.paid)}</TableCell>
                      <TableCell className="text-right font-mono font-bold">{formatCurrency(supplier.outstanding)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardContent className="px-0 pt-4">
                <h3 className="px-4 pb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Items supplied</h3>
                <Table>
                  <TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Value</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {data.items.length === 0 && <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">No items in this period.</TableCell></TableRow>}
                    {data.items.map((item, index) => (
                      <TableRow key={`${item.product}-${index}`}>
                        <TableCell className="font-medium">{item.product}{item.sku ? <span className="font-mono text-xs text-muted-foreground"> · {item.sku}</span> : null}</TableCell>
                        <TableCell className="text-right font-mono">{formatNumber(item.quantity)}</TableCell>
                        <TableCell className="text-right font-mono">{formatCurrency(item.value)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-2 pt-4">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Payments by method</h3>
                {data.payment_methods.length === 0 && <p className="text-sm text-muted-foreground">No payments in this period.</p>}
                {data.payment_methods.map((method) => (
                  <div key={method.method} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-sm">
                    <div className="flex items-center gap-2"><Badge variant="outline">{method.method}</Badge><span className="font-mono text-xs text-muted-foreground">{method.count} payment(s)</span></div>
                    <span className="font-mono font-bold">{formatCurrency(method.value)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="px-0 pt-4">
              <h3 className="px-4 pb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Purchase orders</h3>
              <Table>
                <TableHeader><TableRow><TableHead>Reference</TableHead><TableHead>Supplier</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
                <TableBody>
                  {data.orders.length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">No purchase orders in this period.</TableCell></TableRow>}
                  {data.orders.map((order, index) => (
                    <TableRow key={`${order.reference}-${index}`}>
                      <TableCell className="font-mono text-xs">{order.reference}</TableCell>
                      <TableCell>{order.supplier ?? '—'}</TableCell>
                      <TableCell className="font-mono text-xs">{order.date ? formatDate(order.date) : '—'}</TableCell>
                      <TableCell><Badge variant="outline">{order.status}</Badge></TableCell>
                      <TableCell className="text-right font-mono font-bold">{formatCurrency(order.total)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}

function ReportStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-sm font-bold text-foreground">{value}</p>
    </div>
  )
}
