import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ClipboardCheck,
  Layers,
  Plus,
  Scale,
  Trash2,
  Wallet,
} from 'lucide-react'
import { auditsApi, type Audit } from '@/lib/api/endpoints/audits'
import { bankReconciliationApi, type BankReconciliationRecord } from '@/lib/api/endpoints/bank-reconciliation'
import { pettyCashApi, type PettyCashReconciliation } from '@/lib/api/endpoints/petty-cash'
import { saleSessionApi, shiftApi, type SaleSessionSummary, type Shift } from '@/lib/api/endpoints/shifts'
import { financialAuditsApi, type FinancialAuditVariance } from '@/lib/api/endpoints/financial-audits'
import { PageHeader } from '@/components/common/page-header'
import { Pagination } from '@/components/common/pagination'
import { LoadingState } from '@/components/common/loading-state'
import { EmptyState } from '@/components/common/empty-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

type VarianceSource =
  | 'sale_session_stock'
  | 'shift_cash'
  | 'shift_stock'
  | 'audit'
  | 'petty_cash'
  | 'bank'
  | 'financial_audit'
  | 'manual'

interface VarianceRow {
  id: string
  date: string | null
  source: VarianceSource
  sourceLabel: string
  reference: string
  description: string
  expected: number | null
  actual: number | null
  variance: number | null
  varianceQty?: number | null
  note?: string | null
  link?: string
}

interface ManualVarianceEntry {
  id: string
  date: string
  category: string
  reference: string
  description: string
  expected: number | null
  actual: number | null
  variance: number
  note: string
  created_at: string
}

const MANUAL_KEY = 'sm_variance_manual_entries_v1'
const PAGE_SIZE = 20

const SOURCE_LABELS: Record<VarianceSource, string> = {
  sale_session_stock: 'Sale Session Stock',
  shift_cash: 'Shift Cash',
  shift_stock: 'Shift Stock',
  audit: 'Audit',
  petty_cash: 'Petty Cash',
  bank: 'Bank Reconciliation',
  financial_audit: 'Financial Audit',
  manual: 'Manual Entry',
}

function loadManual(): ManualVarianceEntry[] {
  try {
    const raw = localStorage.getItem(MANUAL_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as ManualVarianceEntry[]) : []
  } catch {
    return []
  }
}

function saveManual(rows: ManualVarianceEntry[]) {
  localStorage.setItem(MANUAL_KEY, JSON.stringify(rows))
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function varianceTone(value: number | null | undefined) {
  if (value == null) return 'text-muted-foreground'
  if (Math.abs(value) < 0.005) return 'text-success'
  return value > 0 ? 'text-warning' : 'text-destructive'
}

function varianceBadge(value: number | null | undefined) {
  if (value == null) return <Badge variant="outline">N/A</Badge>
  if (Math.abs(value) < 0.005) return <Badge variant="success">Balanced</Badge>
  if (value > 0) return <Badge variant="warning">Over</Badge>
  return <Badge variant="destructive">Short</Badge>
}

function inRange(dateStr: string | null | undefined, from: string, to: string) {
  if (!from && !to) return true
  if (!dateStr) return false
  const d = dateStr.slice(0, 10)
  if (from && d < from) return false
  if (to && d > to) return false
  return true
}

function sourceBadge(source: VarianceSource) {
  const map: Record<VarianceSource, 'default' | 'secondary' | 'outline' | 'warning' | 'success' | 'destructive'> = {
    sale_session_stock: 'warning',
    shift_cash: 'default',
    shift_stock: 'secondary',
    audit: 'outline',
    petty_cash: 'secondary',
    bank: 'outline',
    financial_audit: 'destructive',
    manual: 'default',
  }
  return <Badge variant={map[source]}>{SOURCE_LABELS[source]}</Badge>
}

export function VarianceReportPage() {
  const [sourceFilter, setSourceFilter] = useState<'all' | VarianceSource>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [q, setQ] = useState('')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('table')
  const [page, setPage] = useState(1)
  const [manual, setManual] = useState<ManualVarianceEntry[]>(() => loadManual())
  const [showManualForm, setShowManualForm] = useState(false)
  const [draft, setDraft] = useState({
    date: new Date().toISOString().slice(0, 10),
    category: 'Stock',
    reference: '',
    description: '',
    expected: '',
    actual: '',
    note: '',
  })

  const sessionsQ = useQuery({ queryKey: ['variance', 'sale-sessions'], queryFn: () => saleSessionApi.list({ per_page: 100 }) })
  const shiftsQ = useQuery({ queryKey: ['variance', 'shifts'], queryFn: () => shiftApi.history({ per_page: 100 }) })
  const auditsQ = useQuery({ queryKey: ['variance', 'audits'], queryFn: () => auditsApi.list({ per_page: 100 }) })
  const pettyQ = useQuery({ queryKey: ['variance', 'petty-reconciliations'], queryFn: () => pettyCashApi.reconciliations({ per_page: 100 }) })
  const bankQ = useQuery({ queryKey: ['variance', 'bank-reconciliations'], queryFn: () => bankReconciliationApi.reconciliations({ per_page: 100 }) })
  const auditVarQ = useQuery({ queryKey: ['variance', 'financial-audits'], queryFn: () => financialAuditsApi.variances({ per_page: 100 }) })

  const rows = useMemo<VarianceRow[]>(() => {
    const out: VarianceRow[] = []

    for (const s of (sessionsQ.data?.data ?? []) as SaleSessionSummary[]) {
      const baseRef = s.reference
      const who = `${s.user_name ?? 'Staff'}${s.branch_name ? ` · ${s.branch_name}` : ''}`
      const link = `/sales/sessions/${s.id}`
      const stockVar = num(s.closing_variance_value ?? s.stock_variance)
      const cashVar = num(s.variance)

      if (stockVar !== null || s.status === 'closed') {
        out.push({
          id: `ss-stock-${s.id}`,
          date: s.closed_at ?? s.opened_at ?? null,
          source: 'sale_session_stock',
          sourceLabel: SOURCE_LABELS.sale_session_stock,
          reference: baseRef,
          description: `${who} · sale session stock (open/close)`,
          expected: num(s.closing_stock_value ?? s.opening_stock_value),
          actual: num(s.closing_counted_value ?? s.closing_stock_value),
          variance: stockVar,
          varianceQty: num(s.closing_variance_qty),
          note: s.status === 'open' ? 'Session still open' : null,
          link,
        })
      }

      if (cashVar !== null || (s.status === 'closed' && s.closing_amount !== null)) {
        out.push({
          id: `ss-cash-${s.id}`,
          date: s.closed_at ?? s.opened_at ?? null,
          source: 'shift_cash',
          sourceLabel: 'Sale Session Cash',
          reference: baseRef,
          description: `${who} · sale session cash variance`,
          expected: num(s.expected_cash),
          actual: num(s.closing_amount),
          variance: cashVar,
          note: null,
          link,
        })
      }
    }

    for (const sh of (shiftsQ.data?.data ?? []) as Shift[]) {
      const ref = sh.reference ?? `Shift #${sh.id}`
      const desc = `${sh.user_name ?? 'Staff'}${sh.branch_name ? ` · ${sh.branch_name}` : ''}`
      const cashVar = num(sh.variance)
      const stockVar = num(sh.stock_variance)
      const link = `/sales/shifts/${sh.id}`

      if (cashVar !== null || sh.status === 'closed') {
        out.push({
          id: `sh-cash-${sh.id}`,
          date: sh.closed_at ?? sh.opened_at ?? null,
          source: 'shift_cash',
          sourceLabel: SOURCE_LABELS.shift_cash,
          reference: ref,
          description: `${desc} · shift cash/drawer variance`,
          expected: num(sh.expected_cash),
          actual: num(sh.actual_cash),
          variance: cashVar,
          note: null,
          link,
        })
      }
      if (stockVar !== null) {
        out.push({
          id: `sh-stock-${sh.id}`,
          date: sh.closed_at ?? sh.opened_at ?? null,
          source: 'shift_stock',
          sourceLabel: SOURCE_LABELS.shift_stock,
          reference: ref,
          description: `${desc} · shift stock variance`,
          expected: null,
          actual: null,
          variance: stockVar,
          note: null,
          link,
        })
      }
    }

    for (const a of (auditsQ.data?.data ?? []) as Audit[]) {
      out.push({
        id: `audit-${a.id}`,
        date: a.audit_date ?? a.created_at ?? null,
        source: 'audit',
        sourceLabel: SOURCE_LABELS.audit,
        reference: a.reference ?? `Audit #${a.id}`,
        description: `${a.branch_name ?? 'Branch'}${a.vault_label ? ` · ${a.vault_label}` : ''} · ${a.status}`,
        expected: null,
        actual: null,
        variance: num(a.summary?.variance_value),
        varianceQty: num(a.summary?.variance_qty),
        note: a.general_findings ?? null,
      })
    }

    for (const p of (pettyQ.data?.data ?? []) as PettyCashReconciliation[]) {
      out.push({
        id: `petty-${p.id}`,
        date: p.date ?? p.created_at ?? null,
        source: 'petty_cash',
        sourceLabel: SOURCE_LABELS.petty_cash,
        reference: p.account_code ?? `Petty #${p.account_id}`,
        description: `${p.account_name ?? 'Petty cash account'} reconciliation`,
        expected: num(p.system_amount),
        actual: num(p.counted_amount),
        variance: num(p.variance),
        note: p.notes ?? null,
      })
    }

    for (const b of (bankQ.data?.data ?? []) as BankReconciliationRecord[]) {
      out.push({
        id: `bank-${b.id}`,
        date: b.date ?? b.created_at ?? null,
        source: 'bank',
        sourceLabel: SOURCE_LABELS.bank,
        reference: b.account_code ?? `Bank #${b.account_id}`,
        description: `${b.account_name ?? 'Bank account'} reconciliation`,
        expected: num(b.system_balance),
        actual: num(b.statement_balance),
        variance: num(b.variance),
        note: b.notes ?? null,
      })
    }

    for (const v of (auditVarQ.data?.data ?? []) as FinancialAuditVariance[]) {
      out.push({
        id: `fa-var-${v.id}`,
        date: v.transaction_date ?? v.created_at ?? null,
        source: 'financial_audit',
        sourceLabel: `${SOURCE_LABELS.financial_audit} · ${v.category}`,
        reference: v.reference,
        description: `${v.audit_reference ? `${v.audit_reference} · ` : ''}${v.description || v.category}${v.review_status ? ` · ${v.review_status.replace(/_/g, ' ')}` : ''}`,
        expected: num(v.system_amount),
        actual: num(v.bank_amount),
        variance: num(v.variance),
        note: v.comment ?? null,
      })
    }

    for (const m of manual) {
      out.push({
        id: `manual-${m.id}`,
        date: m.date,
        source: 'manual',
        sourceLabel: m.category ? `Manual · ${m.category}` : SOURCE_LABELS.manual,
        reference: m.reference || 'Manual',
        description: m.description || 'Manual variance entry',
        expected: m.expected,
        actual: m.actual,
        variance: m.variance,
        note: m.note || null,
      })
    }

    return out.sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))
  }, [sessionsQ.data, shiftsQ.data, auditsQ.data, pettyQ.data, bankQ.data, auditVarQ.data, manual])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows.filter((r) => {
      if (sourceFilter !== 'all' && r.source !== sourceFilter) return false
      if (!inRange(r.date, from, to)) return false
      if (needle) {
        const hay = `${r.reference} ${r.description} ${r.sourceLabel} ${r.note ?? ''}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
  }, [rows, sourceFilter, from, to, q])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const stats = useMemo(() => {
    const total = filtered.length
    const withVariance = filtered.filter((r) => Math.abs(Number(r.variance ?? 0)) > 0.005).length
    const net = filtered.reduce((sum, r) => sum + Number(r.variance ?? 0), 0)
    const abs = filtered.reduce((sum, r) => sum + Math.abs(Number(r.variance ?? 0)), 0)
    const sessionStock = filtered.filter((r) => r.source === 'sale_session_stock').reduce((s, r) => s + Number(r.variance ?? 0), 0)
    const shiftCash = filtered.filter((r) => r.source === 'shift_cash').reduce((s, r) => s + Number(r.variance ?? 0), 0)
    const audit = filtered.filter((r) => r.source === 'audit').reduce((s, r) => s + Number(r.variance ?? 0), 0)
    const manualCount = filtered.filter((r) => r.source === 'manual').length
    return { total, withVariance, net, abs, sessionStock, shiftCash, audit, manualCount }
  }, [filtered])

  const ribbon = [
    { label: 'Variance Records', value: formatNumber(stats.total), hint: `${formatNumber(stats.withVariance)} with variance`, icon: Scale, tone: 'text-primary' },
    { label: 'Net Variance', value: formatCurrency(stats.net), hint: `Abs ${formatCurrency(stats.abs)}`, icon: stats.net >= 0 ? ArrowUpRight : ArrowDownRight, tone: varianceTone(stats.net) },
    { label: 'Session Stock', value: formatCurrency(stats.sessionStock), hint: 'Open/close stock variance', icon: Layers, tone: varianceTone(stats.sessionStock) },
    { label: 'Shift / Session Cash', value: formatCurrency(stats.shiftCash), hint: 'Cash drawer variance', icon: Wallet, tone: varianceTone(stats.shiftCash) },
    { label: 'Audit Variance', value: formatCurrency(stats.audit), hint: `${formatNumber(stats.manualCount)} manual entries`, icon: ClipboardCheck, tone: varianceTone(stats.audit) },
  ]

  const isLoading = sessionsQ.isLoading || shiftsQ.isLoading || auditsQ.isLoading || pettyQ.isLoading || bankQ.isLoading || auditVarQ.isLoading
  const hasError = sessionsQ.isError || shiftsQ.isError || auditsQ.isError || pettyQ.isError || bankQ.isError || auditVarQ.isError

  function addManualEntry() {
    const expected = draft.expected === '' ? null : Number(draft.expected)
    const actual = draft.actual === '' ? null : Number(draft.actual)
    const variance = actual !== null && expected !== null ? actual - expected : Number(actual ?? expected ?? 0)
    if (!draft.description.trim() && !draft.reference.trim()) return
    const entry: ManualVarianceEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      date: draft.date || new Date().toISOString().slice(0, 10),
      category: draft.category.trim() || 'Manual',
      reference: draft.reference.trim(),
      description: draft.description.trim(),
      expected,
      actual,
      variance,
      note: draft.note.trim(),
      created_at: new Date().toISOString(),
    }
    const next = [entry, ...manual]
    setManual(next)
    saveManual(next)
    setDraft({ date: new Date().toISOString().slice(0, 10), category: 'Stock', reference: '', description: '', expected: '', actual: '', note: '' })
    setShowManualForm(false)
    setPage(1)
  }

  function removeManualEntry(id: string) {
    const next = manual.filter((m) => m.id !== id)
    setManual(next)
    saveManual(next)
  }

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader
        title="Variance Report"
        description="Track stock and cash variances across sale sessions, shifts, audits, reconciliations, and manual entries."
      >
        <Button onClick={() => setShowManualForm((v) => !v)}><Plus className="h-4 w-4" /> Manual Variance</Button>
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        {ribbon.map((card) => (
          <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
              <card.icon className={`h-4 w-4 ${card.tone}`} />
            </div>
            <p className={`mt-2 font-mono text-xl font-bold ${card.tone}`}>{card.value}</p>
            <p className="mt-1 font-mono text-[9px] text-muted-foreground">{card.hint}</p>
          </div>
        ))}
      </div>

      {showManualForm && (
        <Card className="border-primary/20">
          <CardContent className="p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><Plus className="h-4 w-4" /></div>
              <div>
                <p className="text-sm font-semibold text-foreground">Record Manual Variance</p>
                <p className="text-[11px] text-muted-foreground">Use for stock/session/shift variances not captured automatically.</p>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
              <div className="grid gap-1"><Label className="text-[10px] uppercase tracking-wider">Date</Label><Input type="date" value={draft.date} onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))} className="h-9" /></div>
              <div className="grid gap-1"><Label className="text-[10px] uppercase tracking-wider">Category</Label>
                <select value={draft.category} onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value }))} className="h-9 rounded-xl border border-input-border bg-surface-elevated px-3 text-sm text-foreground">
                  <option>Stock</option><option>Cash</option><option>Sale Session</option><option>Shift</option><option>Audit</option><option>Other</option>
                </select>
              </div>
              <div className="grid gap-1"><Label className="text-[10px] uppercase tracking-wider">Reference</Label><Input value={draft.reference} onChange={(e) => setDraft((d) => ({ ...d, reference: e.target.value }))} placeholder="e.g. SS-001 / SHIFT-01" className="h-9" /></div>
              <div className="grid gap-1 md:col-span-2 xl:col-span-1"><Label className="text-[10px] uppercase tracking-wider">Description</Label><Input value={draft.description} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} placeholder="What happened" className="h-9" /></div>
              <div className="grid gap-1"><Label className="text-[10px] uppercase tracking-wider">Expected</Label><Input type="number" value={draft.expected} onChange={(e) => setDraft((d) => ({ ...d, expected: e.target.value }))} placeholder="0" className="h-9" /></div>
              <div className="grid gap-1"><Label className="text-[10px] uppercase tracking-wider">Actual / Counted</Label><Input type="number" value={draft.actual} onChange={(e) => setDraft((d) => ({ ...d, actual: e.target.value }))} placeholder="0" className="h-9" /></div>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto]">
              <div className="grid gap-1"><Label className="text-[10px] uppercase tracking-wider">Note</Label><Input value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} placeholder="Optional note" className="h-9" /></div>
              <div className="flex items-end gap-2">
                <Button variant="outline" onClick={() => setShowManualForm(false)}>Cancel</Button>
                <Button onClick={addManualEntry} disabled={!draft.description.trim() && !draft.reference.trim()}>Save Entry</Button>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">Variance is calculated as Actual/Counted minus Expected when both are provided. Manual entries are saved on this device.</p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Source</span>
                <select value={sourceFilter} onChange={(e) => { setSourceFilter(e.target.value as 'all' | VarianceSource); setPage(1) }} className="h-9 rounded-xl border border-input-border bg-surface-elevated px-3 text-sm text-foreground">
                  <option value="all">All variance sources</option>
                  <option value="sale_session_stock">Sale session stock (open/close)</option>
                  <option value="shift_cash">Shift/session cash</option>
                  <option value="shift_stock">Shift stock</option>
                  <option value="audit">Audit report</option>
                  <option value="petty_cash">Petty cash</option>
                  <option value="bank">Bank reconciliation</option>
                  <option value="financial_audit">Financial Audit (posted)</option>
                  <option value="manual">Manual entries</option>
                </select>
              </div>
              <div className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">From</span>
                <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1) }} className="h-9 w-[160px]" />
              </div>
              <div className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">To</span>
                <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1) }} className="h-9 w-[160px]" />
              </div>
              <div className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Search</span>
                <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} placeholder="Reference, staff, note..." className="h-9 w-[220px]" />
              </div>
              {(sourceFilter !== 'all' || from || to || q) && (
                <Button type="button" variant="ghost" size="sm" onClick={() => { setSourceFilter('all'); setFrom(''); setTo(''); setQ(''); setPage(1) }}>Clear</Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <p className="text-xs text-muted-foreground">{formatNumber(filtered.length)} record{filtered.length === 1 ? '' : 's'}</p>
              <div className="inline-flex items-center rounded-xl border border-border bg-background/70 p-1">
                <Button type="button" size="sm" variant={viewMode === 'cards' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('cards')}>Cards</Button>
                <Button type="button" size="sm" variant={viewMode === 'table' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('table')}>Table</Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {hasError && !isLoading && (
        <div className="rounded-2xl border border-warning/30 bg-warning/5 px-4 py-3 text-xs text-warning">
          Some variance sources could not be loaded (permissions or missing data). Showing available records.
        </div>
      )}

      <Card>
        <CardContent className="p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><Scale className="h-4 w-4" /></div>
            <div>
              <h3 className="text-sm font-semibold tracking-tight text-foreground">Variance Records</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">Stock variances from sale session open/close and audits, cash variances from shifts/sessions, reconciliation variances, and manual entries.</p>
            </div>
          </div>

          {isLoading && <LoadingState rows={6} />}
          {!isLoading && paged.length === 0 && (
            <EmptyState title="No variance records" description="Variance records will appear here from sessions, shifts, audits, reconciliations, or manual entries." icon={<AlertTriangle className="h-6 w-6" />} />
          )}

          {!isLoading && paged.length > 0 && viewMode === 'cards' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {paged.map((row) => {
                const isManual = row.source === 'manual'
                return (
                  <div key={row.id} className="rounded-2xl border border-border bg-card p-4 shadow-card">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">{sourceBadge(row.source)}{varianceBadge(row.variance)}</div>
                        <p className="mt-2 truncate text-sm font-semibold text-foreground">{row.reference}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{row.description}</p>
                      </div>
                      {isManual ? (
                        <Button type="button" size="icon-sm" variant="ghost" className="text-destructive" onClick={() => removeManualEntry(row.id.replace('manual-', ''))} aria-label="Remove manual entry">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      ) : null}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Expected</p><p className="mt-1 font-mono font-semibold text-foreground">{row.expected == null ? '—' : formatCurrency(row.expected)}</p></div>
                      <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Actual / Counted</p><p className="mt-1 font-mono font-semibold text-foreground">{row.actual == null ? '—' : formatCurrency(row.actual)}</p></div>
                      <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Variance</p><p className={cn('mt-1 font-mono font-semibold', varianceTone(row.variance))}>{row.variance == null ? '—' : formatCurrency(row.variance)}</p></div>
                      <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Date</p><p className="mt-1 font-semibold text-foreground">{row.date ? formatDateTime(row.date) : '—'}</p></div>
                    </div>
                    {row.varianceQty != null ? <p className="mt-2 text-[11px] text-muted-foreground">Qty variance: <span className={cn('font-mono font-semibold', varianceTone(row.varianceQty))}>{formatNumber(row.varianceQty)}</span></p> : null}
                    {row.note ? <p className="mt-2 line-clamp-2 text-[11px] text-muted-foreground">{row.note}</p> : null}
                    {row.link ? <div className="mt-3 border-t border-border/60 pt-3"><Button asChild size="sm" variant="outline"><Link to={row.link}>Open source</Link></Button></div> : null}
                  </div>
                )
              })}
            </div>
          )}

          {!isLoading && paged.length > 0 && viewMode === 'table' && (
            <div className="overflow-x-auto rounded-xl border border-border/70">
              <table className="w-full min-w-[1100px] text-sm">
                <thead className="bg-surface-sunken/60">
                  <tr className="border-b border-border/70 text-left">
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Date</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Source</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Reference</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Description</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Expected</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Actual</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Variance</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Status</th>
                    <th className="px-3 py-3 text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((row) => (
                    <tr key={row.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-3 py-3 text-xs text-muted-foreground whitespace-nowrap">{row.date ? formatDateTime(row.date) : '—'}</td>
                      <td className="px-3 py-3">{sourceBadge(row.source)}</td>
                      <td className="px-3 py-3 font-mono text-xs font-semibold text-foreground">{row.reference}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground"><p className="max-w-[320px] truncate">{row.description}</p>{row.note ? <p className="max-w-[320px] truncate text-[11px]">{row.note}</p> : null}</td>
                      <td className="px-3 py-3 font-mono text-xs">{row.expected == null ? '—' : formatCurrency(row.expected)}</td>
                      <td className="px-3 py-3 font-mono text-xs">{row.actual == null ? '—' : formatCurrency(row.actual)}</td>
                      <td className={cn('px-3 py-3 font-mono text-xs font-semibold', varianceTone(row.variance))}>{row.variance == null ? '—' : formatCurrency(row.variance)}{row.varianceQty != null ? <span className="ml-1 text-[10px] font-normal text-muted-foreground">(qty {formatNumber(row.varianceQty)})</span> : null}</td>
                      <td className="px-3 py-3">{varianceBadge(row.variance)}</td>
                      <td className="px-3 py-3">
                        <div className="flex justify-end gap-2">
                          {row.link ? <Button asChild size="sm" variant="ghost"><Link to={row.link}>Open</Link></Button> : null}
                          {row.source === 'manual' ? <Button size="sm" variant="ghost" className="text-destructive" onClick={() => removeManualEntry(row.id.replace('manual-', ''))}>Remove</Button> : <span className="text-xs text-muted-foreground">—</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!isLoading && filtered.length > 0 && (
            <div className="mt-4">
              <Pagination page={safePage} lastPage={totalPages} total={filtered.length} totalLabel="records" isFetching={sessionsQ.isFetching || shiftsQ.isFetching || auditsQ.isFetching} onPageChange={setPage} />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
