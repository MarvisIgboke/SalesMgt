import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { LoadingState } from '@/components/common/loading-state'
import { StatusBadge } from '@/components/common/status-badge'
import { salesApi } from '@/lib/api/endpoints/sales'
import { shiftApi } from '@/lib/api/endpoints/shifts'
import { formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

export type ActivityKind = 'sale' | 'shift' | 'session'

export function StaffActivityDetailsModal({
  detail,
  onClose,
}: {
  detail: { kind: ActivityKind; id: number } | null
  onClose: () => void
}) {
  const query = useQuery({
    queryKey: ['staff-activity-detail', detail?.kind, detail?.id],
    queryFn: async () => {
      if (detail!.kind === 'sale') return salesApi.get(detail!.id)
      if (detail!.kind === 'shift') return shiftApi.detail(detail!.id)
      const { saleSessionApi } = await import('@/lib/api/endpoints/shifts')
      return saleSessionApi.detail(detail!.id)
    },
    enabled: detail !== null,
  })
  const data = query.data?.data as never | undefined

  const title = detail?.kind === 'sale' ? 'Sale details' : detail?.kind === 'shift' ? 'Shift details' : 'Sale session details'
  const reference = (data as { reference?: string | null } | undefined)?.reference
  const status = (data as { status?: string } | undefined)?.status
  const href = detail?.kind === 'sale'
    ? `/sales/history/${detail.id}`
    : detail?.kind === 'shift' ? `/staff/shifts/${detail.id}` : null

  const meta = data ? buildMeta(detail!.kind, data) : []
  return (
    <Dialog open={detail !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        {query.isLoading && <LoadingState rows={4} />}
        {data && (
          <>
            <DialogHeader className="flex-row items-start justify-between gap-3 border-b border-border/70 pb-4 pr-6">
              <div>
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{title}</span>
                <DialogTitle className="mt-1 font-mono">{reference ?? `#${detail!.id}`}</DialogTitle>
                <DialogDescription>Record #{detail!.id}</DialogDescription>
              </div>
              <div className="flex items-center gap-2">
                {status && <StatusBadge status={status} />}
                {href && (
                  <a href={href} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="outline"><ExternalLink className="h-3.5 w-3.5" /> Full page</Button>
                  </a>
                )}
              </div>
            </DialogHeader>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-surface-sunken/40 p-3 sm:grid-cols-4">
              {meta.map((m) => (
                <div key={m.label} className="min-w-0">
                  <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{m.label}</p>
                  <p className="mt-1 truncate text-xs font-medium" title={m.value}>{m.value}</p>
                </div>
              ))}
            </div>

            {detail!.kind === 'sale' && renderSale(data)}
            {detail!.kind === 'shift' && renderShift(data)}
            {detail!.kind === 'session' && renderSession(data)}

            <div className="flex justify-end border-t border-border/70 pt-4">
              <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

type AnyRecord = Record<string, unknown>

function buildMeta(kind: ActivityKind, raw: never): Array<{ label: string; value: string }> {
  const d = raw as AnyRecord
  const dt = (v: unknown) => v ? formatDateTime(String(v)) : '—'
  const money = (v: unknown) => formatCurrency(Number(v ?? 0))
  if (kind === 'sale') {
    return [
      { label: 'Staff', value: String(d.sales_rep ?? '—') },
      { label: 'Customer', value: String(d.customer_name ?? 'Walk-in') },
      { label: 'Branch', value: String(d.branch_name ?? '—') },
      { label: 'Date', value: dt(d.created_at) },
      { label: 'Subtotal', value: money(d.subtotal) },
      { label: 'Discount', value: money(d.discount_total) },
      { label: 'Tax', value: money(d.tax_total) },
      { label: 'Total', value: money(d.total) },
    ]
  }
  if (kind === 'shift') {
    return [
      { label: 'Opened by', value: String(d.user_name ?? '—') },
      { label: 'Branch', value: String(d.branch_name ?? '—') },
      { label: 'Opened', value: dt(d.opened_at) },
      { label: 'Closed', value: dt(d.closed_at) },
      { label: 'Opening cash', value: money(d.opening_cash) },
      { label: 'Expected cash', value: money(d.expected_cash) },
      { label: 'Actual cash', value: d.actual_cash == null ? '—' : money(d.actual_cash) },
      { label: 'Sales count', value: formatNumber(Number(d.sales_count ?? 0)) },
    ]
  }
  return [
    { label: 'Staff', value: String(d.user_name ?? '—') },
    { label: 'Branch', value: String(d.branch_name ?? '—') },
    { label: 'Opened', value: dt(d.opened_at) },
    { label: 'Closed', value: dt(d.closed_at) },
    { label: 'Expected cash', value: money(d.expected_cash) },
    { label: 'Closing amount', value: d.closing_amount == null ? '—' : money(d.closing_amount) },
    { label: 'Session sales total', value: money(d.sales_total) },
    { label: 'Session sales count', value: formatNumber(Number(d.sales_count ?? 0)) },
  ]
}

function renderSale(raw: never) {
  const d = raw as AnyRecord
  const items = (d.items ?? []) as AnyRecord[]
  return (
    <section className="space-y-2">
      <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Items ({items.length})</h4>
      {items.length ? (
        <div className="overflow-x-auto rounded-xl border border-border/80">
          <Table>
            <TableHeader><TableRow className="bg-surface-sunken/70">
              <TableHead className="font-mono text-[10px] uppercase">Product</TableHead>
              <TableHead className="font-mono text-[10px] uppercase text-right">Qty</TableHead>
              <TableHead className="font-mono text-[10px] uppercase text-right">Price</TableHead>
              <TableHead className="font-mono text-[10px] uppercase text-right">Total</TableHead>
            </TableRow></TableHeader>
            <TableBody>{items.map((item, i) => (
              <TableRow key={i}>
                <TableCell className="text-xs">{String(item.name ?? '—')}</TableCell>
                <TableCell className="text-right font-mono text-xs">{formatNumber(Number(item.quantity ?? 0))}</TableCell>
                <TableCell className="text-right font-mono text-xs">{formatCurrency(Number(item.unit_price ?? 0))}</TableCell>
                <TableCell className="text-right font-mono text-xs">{formatCurrency(Number(item.line_total ?? 0))}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      ) : <p className="text-xs text-muted-foreground">No item lines available.</p>}
    </section>
  )
}

function renderShift(raw: never) {
  const d = raw as AnyRecord
  const reps = (d.assigned_reps ?? []) as AnyRecord[]
  const kpis = d.kpis as AnyRecord | undefined
  return (
    <>
      {kpis && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: 'Opening float', value: Number(kpis.opening_float ?? 0) },
            { label: 'Gross cash sales', value: Number(kpis.gross_cash_sales ?? 0) },
            { label: 'Net cash sales', value: Number(kpis.net_cash_sales ?? 0) },
            { label: 'Cash transactions', value: Number(kpis.cash_transactions ?? 0) },
          ].map((m) => (
            <div key={m.label} className="rounded-xl border border-border/70 bg-surface-elevated p-3">
              <p className="font-mono text-[9px] uppercase text-muted-foreground">{m.label}</p>
              <p className="mt-1 font-mono text-sm font-bold">{formatNumber(m.value)}</p>
            </div>
          ))}
        </div>
      )}
      <section className="space-y-2">
        <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Assigned staff ({reps.length})</h4>
        <div className="flex flex-wrap gap-1.5">
          {reps.length ? reps.map((r, i) => <Badge key={i} variant="outline">{String(r.name ?? r.user_name ?? 'Staff')}</Badge>) : <span className="text-xs text-muted-foreground">None assigned</span>}
        </div>
      </section>
      {d.notes && <section className="rounded-xl border border-border/70 bg-surface-sunken/40 p-3 text-xs">{String(d.notes)}</section>}
    </>
  )
}

function renderSession(raw: never) {
  const d = raw as AnyRecord
  const rec = d.reconciliation as AnyRecord | undefined
  const sales = (d.sales ?? []) as AnyRecord[]
  return (
    <>
      {rec && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: 'Reconciled total', value: formatCurrency(Number(rec.sales_total ?? 0)) },
            { label: 'Cash sales', value: formatCurrency(Number(rec.cash_sales ?? 0)) },
            { label: 'Digital sales', value: formatCurrency(Number(rec.digital_sales ?? 0)) },
            { label: 'Reconciled count', value: formatNumber(Number(rec.sales_count ?? 0)) },
          ].map((m) => (
            <div key={m.label} className="rounded-xl border border-border/70 bg-surface-elevated p-3">
              <p className="font-mono text-[9px] uppercase text-muted-foreground">{m.label}</p>
              <p className="mt-1 font-mono text-sm font-bold">{m.value}</p>
            </div>
          ))}
        </div>
      )}
      <section className="space-y-2">
        <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Session sales ({sales.length})</h4>
        {sales.length ? (
          <div className="max-h-64 overflow-auto rounded-xl border border-border/80">
            <Table>
              <TableHeader><TableRow className="bg-surface-sunken/70">
                <TableHead className="font-mono text-[10px] uppercase">Reference</TableHead>
                <TableHead className="font-mono text-[10px] uppercase">Customer</TableHead>
                <TableHead className="font-mono text-[10px] uppercase text-right">Total</TableHead>
              </TableRow></TableHeader>
              <TableBody>{sales.map((s, i) => (
                <TableRow key={i}>
                  <TableCell className="font-mono text-xs">{String(s.reference ?? '—')}</TableCell>
                  <TableCell className="text-xs">{String(s.customer_name ?? '—')}</TableCell>
                  <TableCell className="text-right font-mono text-xs">{formatCurrency(Number(s.total ?? 0))}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        ) : <p className="text-xs text-muted-foreground">No sales recorded in this session.</p>}
      </section>
      {d.notes && <section className="rounded-xl border border-border/70 bg-surface-sunken/40 p-3 text-xs">{String(d.notes)}</section>}
    </>
  )
}
