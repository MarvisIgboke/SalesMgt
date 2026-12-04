import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardCheck, Download, FileText, Loader2, Printer } from 'lucide-react'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { usePermissions } from '@/lib/use-permissions'
import { downloadPdf } from '@/lib/pdf'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ErrorState } from '@/components/common/error-state'
import { LoadingState } from '@/components/common/loading-state'
import { saleSessionApi } from '@/lib/api/endpoints/shifts'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessionId: number
  phase: 'open' | 'close'
}

export function StockVarianceReportDialog({ open, onOpenChange, sessionId, phase }: Props) {
  const queryClient = useQueryClient()
  const { can } = usePermissions()

  const query = useQuery({
    queryKey: ['stock-report', sessionId, phase],
    queryFn: () => saleSessionApi.stockReport(sessionId, { phase }),
    enabled: open,
    staleTime: 60_000,
  })

  const report = query.data?.data

  const postAdjustments = useMutation({
    mutationFn: () => saleSessionApi.postStockAdjustments(sessionId, report!.id),
    onSuccess: (response) => {
      toast.success(
        `${response.data.adjustments.length} stock reduction(s) submitted for approval`,
        {
          description:
            response.data.skipped_increases > 0
              ? `${response.data.skipped_increases} increase(s) were skipped — only Purchasing can add stock.`
              : 'The business admin must approve them in Inventory → Adjustments.',
        },
      )
      void queryClient.invalidateQueries({ queryKey: ['stock-report', sessionId, phase] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    },
    onError: (err) => {
      toast.error('Could not post adjustments', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  const exportCsv = () => {
    if (!report) return
    const rows: Array<Array<string | number | null | undefined>> = [
      ['Stock Variance Report', report.reference],
      ['Phase', report.phase],
      ['Shift', report.shift_reference ?? ''],
      ['Sale session', report.sale_session_reference ?? ''],
      ['Branch', report.branch_name],
      ['Department', report.department_name ?? 'Shared'],
      ['Confirmed by', report.confirmed_by_name ?? ''],
      ['Confirmed at', report.confirmed_at ?? ''],
      ['Audit hash', report.audit_hash],
      [],
      ['Product', 'SKU', 'System qty', 'Counted qty', 'Variance qty', 'Unit cost', 'Variance value', 'Note'],
      ...report.lines.map((line) => [
        line.product_name,
        line.sku ?? '',
        line.system_qty,
        line.counted_qty,
        line.variance_qty,
        line.unit_cost,
        line.variance_value,
        line.note ?? '',
      ]),
      [],
      ['Totals', 'System qty', report.totals.system_qty, 'Counted qty', report.totals.counted_qty],
      ['Variance qty', report.totals.variance_qty, 'Variance value', report.totals.variance_value],
      ['Discrepancies', report.totals.discrepancy_count, 'Lines', report.totals.line_count],
    ]

    if (phase === 'close') {
      rows.push(['Expected closing qty', report.totals.expected_closing_qty ?? 0])
      rows.push(['Variance vs expected', report.totals.variance_vs_expected_qty ?? 0])
      rows.push(['System drift', report.totals.system_drift_qty ?? 0])
    }

    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n')

    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `stock-variance-${report.reference}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const exportPdf = () => {
    if (!report) return
    const pad = (value: string, width: number) => value.slice(0, width).padEnd(width, ' ')

    const lines = [
      'SALESMGT - STOCK VARIANCE REPORT',
      `Reference: ${report.reference}`,
      `Phase: ${report.phase.toUpperCase()}`,
      `Shift: ${report.shift_reference ?? '-'}   Sale session: ${report.sale_session_reference ?? '-'}`,
      `Branch: ${report.branch_name}   Department: ${report.department_name ?? 'Shared / all products'}`,
      `Confirmed by: ${report.confirmed_by_name ?? '-'}   At: ${report.confirmed_at ?? '-'}`,
      '',
      `Lines: ${report.totals.line_count}   Mismatches: ${report.totals.discrepancy_count}`,
      `System qty: ${report.totals.system_qty}   Counted qty: ${report.totals.counted_qty}   Variance qty: ${report.totals.variance_qty}`,
      `Variance value: ${formatCurrency(report.totals.variance_value)}`,
    ]

    if (phase === 'close') {
      lines.push(
        `Expected closing: ${report.totals.expected_closing_qty ?? 0}   Variance vs expected: ${report.totals.variance_vs_expected_qty ?? 0}`,
        `System drift: ${report.totals.system_drift_qty ?? 0}`,
      )
    }

    lines.push(
      '',
      `${pad('PRODUCT', 28)} ${pad('SKU', 14)} ${pad('SYSTEM', 9)} ${pad('COUNTED', 9)} ${pad('VAR', 8)} ${pad('VALUE VAR', 12)} NOTE`,
      '-'.repeat(104),
    )

    report.lines.forEach((line) => {
      lines.push(
        `${pad(line.product_name, 28)} ${pad(line.sku ?? '-', 14)} ${pad(String(line.system_qty), 9)} ${pad(String(line.counted_qty), 9)} ${pad(String(line.variance_qty ?? 0), 8)} ${pad(formatCurrency(line.variance_value ?? 0), 12)} ${line.note ?? ''}`,
      )
    })

    lines.push('', `Audit hash: ${report.audit_hash}`)

    downloadPdf(lines, `stock-variance-${report.reference}.pdf`, { fontSize: 8, margin: 32 })
  }

  const print = () => {
    if (!report) return
    const win = window.open('', '_blank')
    if (!win) return
    const rows = report.lines
      .map(
        (line) => `<tr><td>${line.product_name}</td><td>${line.sku ?? ''}</td><td>${line.system_qty}</td><td>${line.counted_qty}</td><td>${line.variance_qty}</td><td>${formatCurrency(line.variance_value)}</td><td>${line.note ?? ''}</td></tr>`,
      )
      .join('')
    win.document.write(`<!doctype html><html><head><title>${report.reference}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#111}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ccc;padding:6px;text-align:left}h1{font-size:20px}.meta{font-size:12px;color:#555}</style></head><body>
      <h1>Stock Variance Report — ${report.phase.toUpperCase()}</h1>
      <p class="meta">${report.reference} · ${report.branch_name} · ${report.department_name ?? 'Shared'} · ${report.confirmed_by_name ?? ''} · ${report.confirmed_at ?? ''}</p>
      <p class="meta">Totals: counted ${formatNumber(report.totals.counted_qty)} · variance ${formatNumber(report.totals.variance_qty)} · value ${formatCurrency(report.totals.variance_value)} · mismatches ${report.totals.discrepancy_count}</p>
      ${phase === 'close' ? `<p class="meta">Expected closing ${formatNumber(report.totals.expected_closing_qty ?? 0)} · variance vs expected ${formatNumber(report.totals.variance_vs_expected_qty ?? 0)} · system drift ${formatNumber(report.totals.system_drift_qty ?? 0)}</p>` : ''}
      <table><thead><tr><th>Product</th><th>SKU</th><th>System</th><th>Counted</th><th>Variance</th><th>Value</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="meta">Audit hash: ${report.audit_hash}</p>
      <script>window.onload=()=>window.print()</script>
      </body></html>`)
    win.document.close()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] max-w-4xl flex-col overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-6 pb-4 pt-6">
          <DialogTitle className="flex items-center gap-2">
            Stock Variance Report
            <Badge variant={phase === 'open' ? 'info' : 'success'}>
              {phase === 'open' ? 'Opening' : 'Closing'}
            </Badge>
          </DialogTitle>
          <DialogDescription>
            {report
              ? `${report.reference} · ${report.branch_name} · ${report.department_name ?? 'Shared / all products'}`
              : 'Loading variance report…'}
          </DialogDescription>
        </DialogHeader>

        {query.isLoading && <LoadingState rows={4} />}
        {query.isError && (
          <div className="px-6 py-4">
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          </div>
        )}

        {report && (
          <>
            <div className="grid grid-cols-2 gap-3 border-b border-border px-6 py-4 sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Lines</p>
                <p className="font-mono text-sm font-bold text-foreground">{report.totals.line_count}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Mismatches</p>
                <p className="font-mono text-sm font-bold text-foreground">{report.totals.discrepancy_count}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Qty variance</p>
                <p className={cn('font-mono text-sm font-bold', report.totals.variance_qty !== 0 ? 'text-warning' : 'text-success')}>
                  {formatNumber(report.totals.variance_qty)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Value variance</p>
                <p className={cn('font-mono text-sm font-bold', report.totals.variance_value !== 0 ? 'text-warning' : 'text-success')}>
                  {formatCurrency(report.totals.variance_value)}
                </p>
              </div>
              {phase === 'close' && (
                <div className="col-span-2 sm:col-span-4">
                  <p className="text-[11px] text-muted-foreground">
                    Expected closing {formatNumber(report.totals.expected_closing_qty ?? 0)} · Variance vs expected{' '}
                    {formatNumber(report.totals.variance_vs_expected_qty ?? 0)} · System drift{' '}
                    {formatNumber(report.totals.system_drift_qty ?? 0)}
                  </p>
                </div>
              )}
            </div>

            {report.stale_snapshot && (
              <p className="border-b border-border px-6 py-2 text-[11px] text-warning">
                This confirmation used a stock template older than 15 minutes. System quantities were re-read at
                submission; review the drift figures before posting adjustments.
              </p>
            )}

            {report.adjustments_posted_at && (
              <p className="border-b border-border px-6 py-2 text-[11px] text-success">
                Discrepancies posted as {report.adjustment_ids.length} stock adjustment(s) by{' '}
                {report.adjustments_posted_by_name ?? 'a manager'} on{' '}
                {new Date(report.adjustments_posted_at).toLocaleString()}.
              </p>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto px-6">
              <Table>
                <TableHeader className="sticky top-0 z-10 bg-card">
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>System</TableHead>
                    <TableHead>Counted</TableHead>
                    <TableHead>Variance</TableHead>
                    <TableHead>Value variance</TableHead>
                    <TableHead>Note</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.lines.map((line) => (
                    <TableRow key={`${line.product_id}:${line.variant_id ?? '0'}`}>
                      <TableCell>
                        <p className="text-sm font-medium text-foreground">{line.product_name}</p>
                        <p className="font-mono text-[10px] text-muted-foreground">{line.sku ?? '—'}</p>
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">{formatNumber(line.system_qty)}</TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">{formatNumber(line.counted_qty)}</TableCell>
                      <TableCell
                        className={cn(
                          'font-mono text-xs tabular-nums',
                          line.variance_qty !== 0 ? 'text-warning' : 'text-muted-foreground',
                        )}
                      >
                        {(line.variance_qty ?? 0) > 0 ? '+' : ''}
                        {formatNumber(line.variance_qty ?? 0)}
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">{formatCurrency(line.variance_value)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{line.note ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <p className="truncate border-t border-border px-6 py-2 font-mono text-[10px] text-muted-foreground">
              SHA-256: {report.audit_hash}
            </p>
          </>
        )}

        <DialogFooter className="border-t border-border px-6 py-4">
          {report && can('inventory.adjust') && report.totals.discrepancy_count > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="mr-auto"
              loading={postAdjustments.isPending}
              disabled={!!report.adjustments_posted_at}
              onClick={() => postAdjustments.mutate()}
              title={report.adjustments_posted_at ? 'Adjustments already posted' : 'Create stock adjustments for each discrepancy'}
            >
              {postAdjustments.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ClipboardCheck className="h-4 w-4" />
              )}
              {report.adjustments_posted_at ? 'Adjustments posted' : 'Post discrepancies as adjustments'}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button variant="outline" size="sm" onClick={print} disabled={!report}>
            <Printer className="h-4 w-4" />
            Print
          </Button>
          <Button variant="outline" size="sm" onClick={exportPdf} disabled={!report}>
            <FileText className="h-4 w-4" />
            PDF
          </Button>
          <Button size="sm" onClick={exportCsv} disabled={!report}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
