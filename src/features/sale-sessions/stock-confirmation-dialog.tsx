import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Loader2, RotateCcw } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SearchInput } from '@/components/common/search-input'
import { ErrorState } from '@/components/common/error-state'
import { LoadingState } from '@/components/common/loading-state'
import { saleSessionApi, type StockConfirmationPayload, type StockCountLine } from '@/lib/api/endpoints/shifts'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'

type Phase = 'open' | 'close'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  shiftId: number
  sessionId?: number
  phase: Phase
  pending?: boolean
  onConfirm: (payload: StockConfirmationPayload) => void
}

const lineKey = (line: StockCountLine) => `${line.product_id}:${line.variant_id ?? '0'}`

export function StockConfirmationDialog({
  open,
  onOpenChange,
  shiftId,
  sessionId,
  phase,
  pending = false,
  onConfirm,
}: Props) {
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [search, setSearch] = useState('')
  const [onlyMismatches, setOnlyMismatches] = useState(false)
  const [hideZero, setHideZero] = useState(false)
  const initialised = useRef<string | null>(null)

  const templateQuery = useQuery({
    queryKey: ['stock-confirmation', shiftId, sessionId, phase],
    queryFn: () => saleSessionApi.stockTemplate({ shift_id: shiftId, sale_session_id: sessionId, phase }),
    enabled: open,
    staleTime: 30_000,
  })

  const template = templateQuery.data?.data

  useEffect(() => {
    if (!template) return
    const key = `${template.shift_id}:${template.phase}:${template.snapshot_at}`
    if (initialised.current === key) return
    initialised.current = key

    const next: Record<string, string> = {}
    template.lines.forEach((line) => {
      next[lineKey(line)] = String(line.system_qty)
    })
    setCounts(next)
    setNotes({})
    setSearch('')
    setOnlyMismatches(false)
    setHideZero(false)
  }, [template])

  const visibleLines = useMemo(() => {
    if (!template) return []
    const term = search.trim().toLowerCase()

    return template.lines.filter((line) => {
      const counted = Number(counts[lineKey(line)] ?? line.system_qty)
      if (onlyMismatches && Math.abs(counted - line.system_qty) < 0.001) return false
      if (hideZero && line.system_qty === 0 && counted === 0) return false
      if (!term) return true
      return (
        line.product_name.toLowerCase().includes(term) ||
        (line.sku ?? '').toLowerCase().includes(term) ||
        (line.department_name ?? '').toLowerCase().includes(term)
      )
    })
  }, [template, counts, search, onlyMismatches, hideZero])

  const summary = useMemo(() => {
    let countedQty = 0
    let countedValue = 0
    let discrepancies = 0
    let openingCounted = 0
    let sold = 0

    template?.lines.forEach((line) => {
      const counted = Number(counts[lineKey(line)] ?? line.system_qty)
      countedQty += counted
      countedValue += counted * line.unit_cost
      openingCounted += line.opening_counted_qty ?? line.system_qty
      sold += line.sold_qty ?? 0
      if (Math.abs(counted - line.system_qty) >= 0.001) discrepancies++
    })

    return {
      countedQty,
      countedValue,
      discrepancies,
      varianceQty: countedQty - (template?.totals.system_qty ?? 0),
      varianceValue: countedValue - (template?.totals.system_value ?? 0),
      expectedClosing: openingCounted - sold,
      varianceVsExpected: countedQty - (openingCounted - sold),
    }
  }, [template, counts])

  const setCount = (key: string, value: string) =>
    setCounts((prev) => ({ ...prev, [key]: value }))

  const acceptAll = () => {
    if (!template) return
    const next: Record<string, string> = {}
    template.lines.forEach((line) => {
      next[lineKey(line)] = String(line.system_qty)
    })
    setCounts(next)
    setNotes({})
  }

  const submit = () => {
    if (!template) return

    const lines = template.lines.map((line) => {
      const raw = counts[lineKey(line)]
      return {
        product_id: line.product_id,
        variant_id: line.variant_id,
        counted_qty: raw === '' || raw === undefined ? null : Number(raw),
        note: notes[lineKey(line)]?.trim() || undefined,
      }
    })

    if (!lines.some((line) => line.counted_qty !== null)) return

    onConfirm({
      snapshot_at: template.snapshot_at,
      lines,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] max-w-4xl flex-col overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-6 pb-4 pt-6">
          <DialogTitle>
            {phase === 'open' ? 'Confirm opening stock' : 'Confirm closing stock'}
          </DialogTitle>
          <DialogDescription>
            {template
              ? `${template.branch_name} · ${template.department_name ?? 'Shared / all products'} · ${template.lines.length} items. Blank counts use the system quantity.`
              : 'Loading your department stock list…'}
          </DialogDescription>
        </DialogHeader>

        {templateQuery.isLoading && <LoadingState rows={4} />}
        {templateQuery.isError && (
          <div className="px-6 py-4">
            <ErrorState error={templateQuery.error} onRetry={() => templateQuery.refetch()} />
          </div>
        )}

        {template && (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-6 py-3">
              <SearchInput
                placeholder="Search products or SKU…"
                className="min-w-[200px] flex-1"
                onSearch={setSearch}
              />
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={onlyMismatches}
                  onChange={(e) => setOnlyMismatches(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Only mismatches
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={hideZero}
                  onChange={(e) => setHideZero(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Hide zero stock
              </label>
              <Button type="button" variant="outline" size="sm" onClick={acceptAll}>
                <RotateCcw className="h-3.5 w-3.5" />
                Reset to system
              </Button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6">
              <Table>
                <TableHeader className="sticky top-0 z-10 bg-card">
                  <TableRow>
                    <TableHead className="min-w-[190px]">Product</TableHead>
                    <TableHead>System qty</TableHead>
                    {phase === 'close' && <TableHead>Sold</TableHead>}
                    <TableHead className="min-w-[130px]">Counted qty</TableHead>
                    <TableHead>Variance</TableHead>
                    <TableHead>Value variance</TableHead>
                    <TableHead className="min-w-[170px]">Note</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleLines.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={phase === 'close' ? 7 : 6} className="py-8 text-center text-sm text-muted-foreground">
                        No products match these filters.
                      </TableCell>
                    </TableRow>
                  )}
                  {visibleLines.map((line) => {
                    const key = lineKey(line)
                    const counted = Number(counts[key] ?? line.system_qty)
                    const variance = counted - line.system_qty
                    const mismatch = Math.abs(variance) >= 0.001

                    return (
                      <TableRow key={key}>
                        <TableCell>
                          <p className="text-sm font-medium text-foreground">{line.product_name}</p>
                          <p className="font-mono text-[10px] text-muted-foreground">
                            {line.sku ?? '—'}
                            {line.variant_name ? ` · ${line.variant_name}` : ''}
                            {line.unit ? ` · ${line.unit}` : ''}
                          </p>
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {formatNumber(line.system_qty)}
                        </TableCell>
                        {phase === 'close' && (
                          <TableCell className="tabular-nums text-muted-foreground">
                            {formatNumber(line.sold_qty ?? 0)}
                          </TableCell>
                        )}
                        <TableCell>
                          <Input
                            type="number"
                            min={0}
                            step="0.001"
                            value={counts[key] ?? ''}
                            onChange={(e) => setCount(key, e.target.value)}
                            aria-label={`Counted quantity for ${line.product_name}`}
                            className={cn('h-9', mismatch && 'border-warning text-warning')}
                          />
                        </TableCell>
                        <TableCell
                          className={cn(
                            'font-mono text-xs tabular-nums',
                            mismatch ? 'text-warning' : 'text-muted-foreground',
                          )}
                        >
                          {variance > 0 ? '+' : ''}
                          {formatNumber(variance)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'font-mono text-xs tabular-nums',
                            mismatch ? 'text-warning' : 'text-muted-foreground',
                          )}
                        >
                          {formatCurrency(counted * line.unit_cost - line.system_value)}
                        </TableCell>
                        <TableCell>
                          <Input
                            value={notes[key] ?? ''}
                            onChange={(e) =>
                              setNotes((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                            placeholder={mismatch ? 'Explain…' : '—'}
                            aria-label={`Note for ${line.product_name}`}
                            className="h-9"
                          />
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="border-t border-border bg-surface-sunken px-6 py-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Lines</Label>
                  <p className="font-mono text-sm font-bold text-foreground">{template.lines.length}</p>
                </div>
                <div>
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Counted qty</Label>
                  <p className="font-mono text-sm font-bold text-foreground">{formatNumber(summary.countedQty)}</p>
                </div>
                <div>
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Qty variance</Label>
                  <p className={cn('font-mono text-sm font-bold', summary.varianceQty !== 0 ? 'text-warning' : 'text-success')}>
                    {summary.varianceQty > 0 ? '+' : ''}
                    {formatNumber(summary.varianceQty)}
                  </p>
                </div>
                <div>
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Mismatches</Label>
                  <p className={cn('font-mono text-sm font-bold', summary.discrepancies > 0 ? 'text-warning' : 'text-success')}>
                    {summary.discrepancies}
                  </p>
                </div>
              </div>
              {phase === 'close' && (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Expected closing qty: {formatNumber(summary.expectedClosing)} · Variance vs expected:{' '}
                  <span className={summary.varianceVsExpected !== 0 ? 'text-warning' : 'text-success'}>
                    {formatNumber(summary.varianceVsExpected)}
                  </span>{' '}
                  · System drift: {formatNumber(template.totals.system_drift_qty ?? 0)}
                </p>
              )}
            </div>

            <DialogFooter className="border-t border-border px-6 py-4">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                loading={pending}
                disabled={pending}
                onClick={submit}
              >
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Confirm stock & {phase === 'open' ? 'open sale' : 'close sale'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
