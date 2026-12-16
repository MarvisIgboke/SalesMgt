import { useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Download, FileText, Printer, RefreshCw, Send, ShieldCheck } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState } from '@/components/common/error-state'
import { LoadingState } from '@/components/common/loading-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardList, ListCard } from '@/components/common/card-list'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useAppStore } from '@/stores/app'
import { reportsApi, type EndOfDayReport } from '@/lib/api/endpoints/reports'
import { reportRunApi } from '@/lib/api/endpoints/report-runs'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { downloadPdf } from '@/lib/pdf'
import { cn, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

function powerLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours > 0 ? `${hours}h ${rest}m` : `${rest}m`
}

type ExportSection = { title: string; headers: string[]; rows: string[][] }

/** Every section shown on screen, in the same order, for PDF and print output. */
function buildExportSections(report: EndOfDayReport): ExportSection[] {
  const money = (value: number) => formatCurrency(value)
  const count = (value: number) => formatNumber(value)
  const text = (value?: string | null) => value ?? '—'

  return [
    {
      title: 'Headline',
      headers: ['Metric', 'Value'],
      rows: Object.entries(report.kpis).map(([key, value]) => [
        key.replace(/_/g, ' '),
        key === 'transactions' ? String(value) : money(value),
      ]),
    },
    {
      title: 'Shift Details',
      headers: ['Reference', 'Operator', 'Status', 'Opening', 'Expected', 'Counted', 'Variance'],
      rows: report.shifts.map((s) => [
        text(s.reference), text(s.operator), s.status,
        money(s.opening_float), money(s.expected_drawer), money(s.actual_cash ?? 0), money(s.variance ?? 0),
      ]),
    },
    {
      title: 'Sale Session Details',
      headers: ['Reference', 'User', 'Status', 'Opening', 'Expected', 'Closing', 'Variance'],
      rows: report.sale_sessions.map((s) => [
        text(s.reference), text(s.user), s.status,
        money(s.opening_balance), money(s.expected_cash), money(s.closing_amount ?? 0), money(s.cash_variance ?? 0),
      ]),
    },
    {
      title: 'Sales Attendants',
      headers: ['Name', 'Role', 'Sales', 'Total', 'Discount', 'Credit', 'Avg Basket'],
      rows: report.attendants.map((a) => [
        a.name, a.role, count(a.sales_count), money(a.sales_total),
        money(a.discount_total), money(a.credit_total), money(a.average_basket),
      ]),
    },
    {
      title: 'Items Sold',
      headers: ['Product', 'SKU', 'Qty', 'Revenue', 'Discount', 'Cost', 'Margin'],
      rows: report.items_sold.map((i) => [
        i.product, text(i.sku), count(i.quantity), money(i.revenue),
        money(i.discount), money(i.cost), money(i.margin),
      ]),
    },
    {
      title: 'Stock at End of Sale',
      headers: ['Session', 'Product', 'System Qty', 'Counted Qty', 'Variance', 'Variance Value'],
      rows: report.stock_at_close.map((r) => [
        text(r.session), r.product, count(r.system_qty), count(r.counted_qty),
        count(r.variance_qty), money(r.variance_value),
      ]),
    },
    {
      title: 'Variance Report',
      headers: ['Till', 'Cash', 'Stock', 'Stock Count', 'Total'],
      rows: [[
        money(report.variance.till), money(report.variance.cash), money(report.variance.stock),
        money(report.variance.count), money(report.variance.total),
      ]],
    },
    {
      title: 'Stock Added on Date',
      headers: ['Batch', 'Product', 'Qty', 'Cost', 'Value', 'Supplier'],
      rows: report.stock_added.map((r) => [
        text(r.batch), text(r.product), count(r.quantity), money(r.cost_price),
        money(r.value), text(r.supplier),
      ]),
    },
    {
      title: 'Expenses',
      headers: ['Reference', 'Description', 'Category', 'Amount', 'Status'],
      rows: report.expenses.map((e) => [
        text(e.reference), e.description, text(e.category), money(e.amount), e.status,
      ]),
    },
    {
      title: 'Power Sources',
      headers: ['Source', 'Type', 'ON', 'OFF', 'Sessions', 'Cost'],
      rows: report.power.map((p) => [
        text(p.source), text(p.type), powerLabel(p.on_minutes), powerLabel(p.off_minutes),
        count(p.sessions), money(p.estimated_cost),
      ]),
    },
    {
      title: 'Balance',
      headers: ['Wallet', 'Pending', 'Tills', 'Receivables', 'Payables', 'Net Position'],
      rows: [[
        money(report.balances.wallet_balance), money(report.balances.wallet_pending),
        money(report.balances.till_cash), money(report.balances.receivables),
        money(report.balances.payables), money(report.balances.net_position),
      ]],
    },
  ]
}

/** Fixed-width friendly row for the Helvetica PDF renderer. */
function pdfRow(cells: string[]): string {
  const maxCell = Math.max(9, Math.floor(118 / cells.length))
  return cells
    .map((cell) => (cell.length > maxCell ? `${cell.slice(0, maxCell - 1)}~` : cell))
    .join(' | ')
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

type SectionKey =
  | 'shifts'
  | 'sale_sessions'
  | 'attendants'
  | 'items_sold'
  | 'stock_at_close'
  | 'variance'
  | 'stock_added'
  | 'expenses'
  | 'power'
  | 'balances'

export function EndOfDayPage() {
  const navigate = useNavigate()
  const branches = useAppStore((s) => s.branches)
  const contextBranch = useAppStore((s) => s.context?.branch?.id)
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [branchId, setBranchId] = useState<string>(contextBranch ? String(contextBranch) : 'all')

  const reportQuery = useQuery({
    queryKey: ['reports', 'end-of-day', date, branchId],
    queryFn: () =>
      reportsApi.endOfDay({
        date,
        branch_id: branchId === 'all' ? undefined : Number(branchId),
      }),
  })

  const report = reportQuery.data?.data

  const generateRun = useMutation({
    mutationFn: () => reportRunApi.create({
      report_type: 'end_of_day',
      branch_id: branchId === 'all' ? null : Number(branchId),
      from: date,
      to: date,
    }),
    onSuccess: (res) => {
      toast.success('End of Day report generated and frozen')
      navigate(`/reports/runs/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not generate report'),
  })

  const sectionRows = useMemo(() => {
    if (!report) return {} as Record<SectionKey, unknown[]>
    return {
      shifts: report.shifts,
      sale_sessions: report.sale_sessions,
      attendants: report.attendants,
      items_sold: report.items_sold,
      stock_at_close: report.stock_at_close,
      variance: [report.variance],
      stock_added: report.stock_added,
      expenses: report.expenses,
      power: report.power,
      balances: [report.balances],
    }
  }, [report])

  const exportCsv = () => {
    if (!report) return
    // [title, display headers, data keys, rows] — labels and keys differ, so
    // keep them side by side instead of using labels as object keys.
    const sections: Array<[string, string[], string[], Array<Record<string, unknown>>]> = [
      ['Headline', ['Metric', 'Value'], ['metric', 'value'], Object.entries(report.kpis).map(([metric, value]) => ({ metric, value }))],
      ['Shifts', ['Reference', 'Branch', 'Operator', 'Status', 'Opening', 'Expected', 'Counted', 'Variance'], ['reference', 'branch', 'operator', 'status', 'opening_float', 'expected_drawer', 'actual_cash', 'variance'], report.shifts as unknown as Array<Record<string, unknown>>],
      ['Sale Sessions', ['Reference', 'User', 'Status', 'Opening', 'Expected', 'Closing', 'Variance'], ['reference', 'user', 'status', 'opening_balance', 'expected_cash', 'closing_amount', 'cash_variance'], report.sale_sessions as unknown as Array<Record<string, unknown>>],
      ['Attendants', ['Name', 'Role', 'Sales', 'Total', 'Discount', 'Credit', 'Avg Basket'], ['name', 'role', 'sales_count', 'sales_total', 'discount_total', 'credit_total', 'average_basket'], report.attendants as unknown as Array<Record<string, unknown>>],
      ['Items Sold', ['Product', 'SKU', 'Qty', 'Revenue', 'Discount', 'Cost', 'Margin'], ['product', 'sku', 'quantity', 'revenue', 'discount', 'cost', 'margin'], report.items_sold as unknown as Array<Record<string, unknown>>],
      ['Stock at Close', ['Session', 'Product', 'System', 'Counted', 'Variance'], ['session', 'product', 'system_qty', 'counted_qty', 'variance_qty'], report.stock_at_close as unknown as Array<Record<string, unknown>>],
      ['Variance', ['Till', 'Cash', 'Stock', 'Count', 'Total'], ['till', 'cash', 'stock', 'count', 'total'], [report.variance as unknown as Record<string, unknown>]],
      ['Stock Added', ['Batch', 'Product', 'Qty', 'Cost', 'Value', 'Supplier'], ['batch', 'product', 'quantity', 'cost_price', 'value', 'supplier'], report.stock_added as unknown as Array<Record<string, unknown>>],
      ['Expenses', ['Reference', 'Description', 'Category', 'Amount', 'Status'], ['reference', 'description', 'category', 'amount', 'status'], report.expenses as unknown as Array<Record<string, unknown>>],
      ['Power Sources', ['Source', 'Type', 'ON', 'OFF', 'Sessions', 'Cost'], ['source', 'type', 'on_minutes', 'off_minutes', 'sessions', 'estimated_cost'], report.power as unknown as Array<Record<string, unknown>>],
      ['Balances', ['Wallet', 'Pending', 'Tills', 'Receivables', 'Payables', 'Net'], ['wallet_balance', 'wallet_pending', 'till_cash', 'receivables', 'payables', 'net_position'], [report.balances as unknown as Record<string, unknown>]],
    ]

    const lines: string[] = [`End of Day Report,${report.date}`]
    sections.forEach(([title, headers, keys, rows]) => {
      lines.push('', title)
      lines.push(headers.join(','))
      rows.forEach((row) =>
        lines.push(keys.map((key) => `"${String(row[key] ?? '').replace(/"/g, '""')}"`).join(',')),
      )
    })
    lines.push('', `Audit hash,${report.audit_hash}`)

    const url = URL.createObjectURL(new Blob(['\uFEFF', lines.join('\n')], { type: 'text/csv;charset=utf-8;' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `end-of-day-${report.date}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const exportPdf = () => {
    if (!report) return
    const lines = [
      'SALESMGT - END OF DAY REPORT',
      `Date: ${report.date}   Branch: ${report.branch.name}`,
      `Generated: ${formatDateTime(report.generated_at)}`,
      '',
    ]

    buildExportSections(report).forEach((section) => {
      lines.push(section.title.toUpperCase(), pdfRow(section.headers))
      if (section.rows.length === 0) {
        lines.push('No records')
      } else {
        section.rows.forEach((row) => lines.push(pdfRow(row)))
      }
      lines.push('')
    })

    lines.push(`Audit hash: ${report.audit_hash}`)
    downloadPdf(lines, `end-of-day-${report.date}.pdf`, { fontSize: 8, margin: 32 })
  }

  const print = () => {
    if (!report) return
    const win = window.open('', '_blank')
    if (!win) return

    const sectionsHtml = buildExportSections(report)
      .map((section) => {
        const head = section.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')
        const body = section.rows.length
          ? section.rows
              .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
              .join('')
          : `<tr><td colspan="${section.headers.length}" class="empty">No records</td></tr>`
        return `<section><h2>${escapeHtml(section.title)}</h2><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`
      })
      .join('')

    win.document.write(`<!doctype html><html><head><title>End of Day ${report.date}</title><style>
      body{font-family:Arial,sans-serif;padding:24px;color:#111;font-size:11px}
      h1{font-size:20px;margin:0 0 4px}
      h2{font-size:13px;margin:18px 0 6px;page-break-after:avoid}
      p.meta{color:#555;margin:0 0 14px}
      table{width:100%;border-collapse:collapse;font-size:10px;margin-bottom:6px;page-break-inside:avoid}
      th,td{border:1px solid #ccc;padding:5px 6px;text-align:left}
      th{background:#f2f2f2;font-weight:bold}
      td.empty{color:#888;font-style:italic}
      section{page-break-inside:avoid}
      @media print{body{padding:0}}
    </style></head><body>
      <h1>End of Day Report - ${escapeHtml(report.date)}</h1>
      <p class="meta">${escapeHtml(report.branch.name)} · Generated ${escapeHtml(formatDateTime(report.generated_at))}</p>
      ${sectionsHtml}
      <p class="meta">Audit hash: ${escapeHtml(report.audit_hash)}</p>
      <script>window.onload=()=>window.print()</script>
    </body></html>`)
    win.document.close()
  }

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="End of Day Report"
        description="Daily reconciliation of sales, tills, stock movements and expenses."
      >
        <Badge variant="outline" className="gap-1 font-mono">
          <ShieldCheck className="h-3 w-3" />
          Audited
        </Badge>
      </PageHeader>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-5">
          <div className="grid gap-1.5">
            <label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Date</label>
            <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="h-9 w-44" />
          </div>
          <div className="grid gap-1.5">
            <label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Branch</label>
            <Select value={branchId} onValueChange={setBranchId}>
              <SelectTrigger className="h-9 w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All branches</SelectItem>
                {branches.map((branch) => (
                  <SelectItem key={branch.id} value={String(branch.id)}>
                    {branch.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={() => void reportQuery.refetch()} disabled={reportQuery.isFetching}>
            <RefreshCw className={cn('h-4 w-4', reportQuery.isFetching && 'animate-spin')} />
          </Button>
          <div className="ml-auto flex gap-2">
            <Button size="sm" onClick={() => generateRun.mutate()} loading={generateRun.isPending} disabled={!report}>
              <Send className="h-4 w-4" /> Generate report run
            </Button>
            <Button variant="outline" size="sm" onClick={print} disabled={!report}>
              <Printer className="h-4 w-4" /> Print
            </Button>
            <Button variant="outline" size="sm" onClick={exportPdf} disabled={!report}>
              <FileText className="h-4 w-4" /> PDF
            </Button>
            <Button size="sm" onClick={exportCsv} disabled={!report}>
              <Download className="h-4 w-4" /> CSV
            </Button>
          </div>
        </CardContent>
      </Card>

      {reportQuery.isLoading && <LoadingState rows={6} />}
      {reportQuery.isError && <ErrorState error={reportQuery.error} onRetry={() => void reportQuery.refetch()} />}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 xl:grid-cols-7">
            <Kpi label="Total Sales" value={formatCurrency(report.kpis.total_sales)} tone="text-primary" />
            <Kpi label="Total Cash" value={formatCurrency(report.kpis.total_cash)} tone="text-success" />
            <Kpi label="Total Credit" value={formatCurrency(report.kpis.total_credit)} tone="text-info" />
            <Kpi label="Total POS" value={formatCurrency(report.kpis.total_pos)} tone="text-primary" />
            <Kpi label="Total Discount" value={formatCurrency(report.kpis.total_discount)} tone="text-warning" />
            <Kpi label="Expenses" value={formatCurrency(report.kpis.expenses_total)} tone="text-destructive" />
            <Kpi label="Net Position" value={formatCurrency(report.kpis.net_position)} tone="text-success" />
          </div>

          {Object.entries(sectionRows).every(([, rows]) => rows.length === 0) && (
            <EmptyState
              title="No activity for this date"
              description="Try another date or branch."
              icon={<FileText className="h-6 w-6" />}
            />
          )}

          <ReportCardSection title="Shift Details" rows={report.shifts.length}>
            {report.shifts.map((shift) => (
              <ListCard
                key={shift.id}
                title={<span className="font-mono">{shift.reference}</span>}
                subtitle={shift.operator ?? '—'}
                meta={<StatusBadge status={shift.status} />}
                fields={[
                  { label: 'Opening', value: formatCurrency(shift.opening_float) },
                  { label: 'Expected', value: formatCurrency(shift.expected_drawer) },
                  { label: 'Counted', value: formatCurrency(shift.actual_cash ?? 0) },
                  {
                    label: 'Variance',
                    value: formatCurrency(shift.variance ?? 0),
                    mono: true,
                    tone: (shift.variance ?? 0) !== 0 ? 'text-warning' : undefined,
                  },
                ]}
              />
            ))}
          </ReportCardSection>

          <ReportCardSection title="Sale Session Details" rows={report.sale_sessions.length}>
            {report.sale_sessions.map((session) => (
              <ListCard
                key={session.id}
                title={<span className="font-mono">{session.reference}</span>}
                subtitle={session.user ?? '—'}
                meta={<StatusBadge status={session.status} />}
                fields={[
                  { label: 'Opening', value: formatCurrency(session.opening_balance) },
                  { label: 'Expected', value: formatCurrency(session.expected_cash) },
                  { label: 'Closing', value: formatCurrency(session.closing_amount ?? 0) },
                  {
                    label: 'Variance',
                    value: formatCurrency(session.cash_variance ?? 0),
                    mono: true,
                    tone: (session.cash_variance ?? 0) !== 0 ? 'text-warning' : undefined,
                  },
                ]}
              />
            ))}
          </ReportCardSection>

          <ReportCardSection title="Sales Attendants" rows={report.attendants.length}>
            {report.attendants.map((attendant) => (
              <ListCard
                key={attendant.user_id}
                title={attendant.name}
                subtitle={attendant.role}
                fields={[
                  { label: 'Sales', value: formatNumber(attendant.sales_count) },
                  { label: 'Total', value: formatCurrency(attendant.sales_total) },
                  { label: 'Discount', value: formatCurrency(attendant.discount_total) },
                  { label: 'Credit', value: formatCurrency(attendant.credit_total) },
                  { label: 'Avg Basket', value: formatCurrency(attendant.average_basket) },
                ]}
              />
            ))}
          </ReportCardSection>

          <ReportCardSection title="Items Sold" rows={report.items_sold.length}>
            {report.items_sold.map((item) => (
              <ListCard
                key={`${item.product_id}-${item.sku}`}
                title={item.product}
                subtitle={<span className="font-mono">{item.sku ?? '—'}</span>}
                fields={[
                  { label: 'Qty', value: formatNumber(item.quantity) },
                  { label: 'Revenue', value: formatCurrency(item.revenue) },
                  { label: 'Discount', value: formatCurrency(item.discount) },
                  { label: 'Cost', value: formatCurrency(item.cost) },
                  {
                    label: 'Margin',
                    value: formatCurrency(item.margin),
                    mono: true,
                    tone: item.margin < 0 ? 'text-destructive' : undefined,
                  },
                ]}
              />
            ))}
          </ReportCardSection>

          <ReportCardSection title="Stock at End of Sale" rows={report.stock_at_close.length}>
            {report.stock_at_close.map((row, index) => (
              <ListCard
                key={`${row.session}-${row.product}-${index}`}
                title={row.product}
                subtitle={<span className="font-mono">{row.session ?? '—'}</span>}
                fields={[
                  { label: 'System Qty', value: formatNumber(row.system_qty) },
                  { label: 'Counted Qty', value: formatNumber(row.counted_qty) },
                  {
                    label: 'Variance',
                    value: formatNumber(row.variance_qty),
                    mono: true,
                    tone: row.variance_qty !== 0 ? 'text-warning' : undefined,
                  },
                  { label: 'Variance Value', value: formatCurrency(row.variance_value) },
                ]}
              />
            ))}
          </ReportCardSection>

          <ReportCardSection title="Variance Report" rows={1}>
            <ListCard
              title="Variance summary"
              fields={[
                { label: 'Till', value: formatCurrency(report.variance.till), mono: true, tone: report.variance.till !== 0 ? 'text-warning' : undefined },
                { label: 'Cash', value: formatCurrency(report.variance.cash), mono: true, tone: report.variance.cash !== 0 ? 'text-warning' : undefined },
                { label: 'Stock', value: formatCurrency(report.variance.stock), mono: true, tone: report.variance.stock !== 0 ? 'text-warning' : undefined },
                { label: 'Stock Count', value: formatCurrency(report.variance.count), mono: true, tone: report.variance.count !== 0 ? 'text-warning' : undefined },
                { label: 'Total', value: formatCurrency(report.variance.total), mono: true, tone: report.variance.total !== 0 ? 'text-warning' : undefined },
              ]}
            />
          </ReportCardSection>

          <ReportCardSection title="Stock Added on Date" rows={report.stock_added.length}>
            {report.stock_added.map((row, index) => (
              <ListCard
                key={`${row.batch}-${index}`}
                title={row.product ?? '—'}
                subtitle={<span className="font-mono">{row.batch ?? '—'}</span>}
                fields={[
                  { label: 'Qty', value: formatNumber(row.quantity) },
                  { label: 'Cost', value: formatCurrency(row.cost_price) },
                  { label: 'Value', value: formatCurrency(row.value) },
                  { label: 'Supplier', value: row.supplier ?? '—' },
                ]}
              />
            ))}
          </ReportCardSection>

          <ReportCardSection title="Expenses" rows={report.expenses.length}>
            {report.expenses.map((expense) => (
              <ListCard
                key={expense.reference}
                title={expense.description}
                subtitle={<span className="font-mono">{expense.reference}</span>}
                meta={<StatusBadge status={expense.status} />}
                fields={[
                  { label: 'Category', value: expense.category ?? '—' },
                  { label: 'Amount', value: formatCurrency(expense.amount) },
                ]}
              />
            ))}
          </ReportCardSection>

          <ReportCardSection title="Power Sources" rows={report.power.length}>
            {report.power.map((row, index) => (
              <ListCard
                key={`${row.source ?? 'power'}-${index}`}
                title={row.source ?? '—'}
                subtitle={<span className="capitalize">{row.type ?? '—'}</span>}
                fields={[
                  { label: 'ON', value: powerLabel(row.on_minutes), mono: true },
                  { label: 'OFF', value: powerLabel(row.off_minutes), mono: true },
                  { label: 'Sessions', value: formatNumber(row.sessions) },
                  { label: 'Cost', value: formatCurrency(row.estimated_cost), mono: true },
                ]}
              />
            ))}
          </ReportCardSection>

          <ReportCardSection title="Balance" rows={1}>
            <ListCard
              title="Balance summary"
              fields={[
                { label: 'Wallet', value: formatCurrency(report.balances.wallet_balance), mono: true },
                { label: 'Pending', value: formatCurrency(report.balances.wallet_pending), mono: true },
                { label: 'Tills', value: formatCurrency(report.balances.till_cash), mono: true },
                { label: 'Receivables', value: formatCurrency(report.balances.receivables), mono: true },
                { label: 'Payables', value: formatCurrency(report.balances.payables), mono: true },
                { label: 'Net Position', value: formatCurrency(report.balances.net_position), mono: true },
              ]}
            />
          </ReportCardSection>

          <p className="truncate font-mono text-[10px] text-muted-foreground">
            Generated {formatDateTime(report.generated_at)} · Audit hash {report.audit_hash}
          </p>
        </>
      )}
    </div>
  )
}

function Kpi({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone)}>{value}</p>
    </div>
  )
}

function ReportCardSection({
  title,
  rows,
  children,
}: {
  title: string
  rows: number
  children: ReactNode
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-sm">{title}</CardTitle>
        <span className="font-mono text-[10px] text-muted-foreground">
          {rows} record{rows === 1 ? '' : 's'}
        </span>
      </CardHeader>
      <CardContent className="pt-0">
        <CardList>{children}</CardList>
      </CardContent>
    </Card>
  )
}
