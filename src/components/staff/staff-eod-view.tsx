import { useState } from 'react'
import {
  BadgeCheck,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Crown,
  FileCheck2,
  FileText,
  Fingerprint,
  Layers,
  Package,
  ShieldCheck,
  Table2,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/common/status-badge'
import type { StaffEodDocument, StaffEodSection } from '@/lib/api/endpoints/staff-eod'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

const MONEY_KEYS = /total|amount|cash|gross|net|sales|refund|income|expense|paid|discount|payroll|deduction|variance|value|balance|tender|receipt|payout|float|drops/i
const ROLE_STYLE: Record<string, { label: string; tone: string; chip: string; icon: LucideIcon }> = {
  rep: { label: 'Sales Floor', tone: 'text-info', chip: 'bg-info/15 text-info border-info/30', icon: ClipboardCheck },
  manager: { label: 'Branch leadership', tone: 'text-warning', chip: 'bg-warning/15 text-warning border-warning/30', icon: Users },
  inventory: { label: 'Inventory & supply', tone: 'text-warning', chip: 'bg-warning/15 text-warning border-warning/30', icon: Package },
  finance: { label: 'Finance control', tone: 'text-success', chip: 'bg-success/15 text-success border-success/30', icon: Wallet },
  hr: { label: 'People & HR', tone: 'text-primary', chip: 'bg-primary/15 text-primary border-primary/30', icon: UserRound },
  audit: { label: 'Audit & compliance', tone: 'text-info', chip: 'bg-info/15 text-info border-info/30', icon: ShieldCheck },
  admin: { label: 'Executive overview', tone: 'text-primary', chip: 'bg-primary/15 text-primary border-primary/30', icon: Crown },
  other: { label: 'Staff activity', tone: 'text-muted-foreground', chip: 'bg-muted/60 text-muted-foreground border-border', icon: FileText },
}

const STATUS_VALUES = new Set([
  'open', 'closed', 'approved', 'rejected', 'pending', 'completed', 'verified', 'paid',
  'credit', 'unpaid', 'active', 'inactive', 'late', 'early out', 'on time', 'matched',
  'submitted', 'cancelled', 'refunded', 'partially_refunded', 'draft', 'finalized',
])

function isStatus(value: unknown): boolean {
  return typeof value === 'string' && STATUS_VALUES.has(value.toLowerCase())
}

function display(value: unknown, label = ''): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (/hours/i.test(label)) return `${formatNumber(value)} hrs`
    if (/days/i.test(label)) return `${formatNumber(value)} days`
    if (Number.isInteger(value) && !MONEY_KEYS.test(label)) return formatNumber(value)
    if (MONEY_KEYS.test(label) || !Number.isInteger(value)) return formatCurrency(value)
    return formatNumber(value)
  }
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function numericScore(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** High-premium, print-ready role-based End of Day report document. */
export function StaffEodView({ document }: { document: StaffEodDocument }) {
  const [activeSection, setActiveSection] = useState<number | 'all'>('all')
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({})
  const [copied, setCopied] = useState(false)
  const role = ROLE_STYLE[document.role_category] ?? ROLE_STYLE.other
  const RoleIcon = role.icon
  const sections = document.sections
  const totalRows = sections.reduce((sum, section) => sum + section.rows.length, 0)

  const highlights = sections.flatMap((section) =>
    section.kpis.map((kpi) => ({ ...kpi, section: section.title })),
  )
    .filter((kpi) => typeof kpi.value === 'number')
    .sort((a, b) => numericScore(b.value) - numericScore(a.value))
    .slice(0, 4)

  const copyReference = () => {
    void navigator.clipboard?.writeText(document.reference).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    })
  }

  const shownSections = activeSection === 'all'
    ? sections.map((section, index) => ({ section, index }))
    : sections.map((section, index) => ({ section, index })).filter((item) => item.index === activeSection)

  return (
    <div className="staff-eod-print mx-auto max-w-6xl space-y-4">
      {/* Cover / hero */}
      <div className="relative overflow-hidden rounded-3xl border border-border/70 bg-card shadow-[0_24px_70px_-38px_rgba(0,0,0,0.75)]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_10%_-10%,hsl(var(--primary)/0.34),transparent_45%),radial-gradient(circle_at_95%_110%,hsl(var(--brand-orange)/0.18),transparent_40%)]" />
        <div className="pointer-events-none absolute -right-8 -top-10 text-primary/[0.07]">
          <RoleIcon className="h-64 w-64" strokeWidth={1} />
        </div>
        <div className="relative h-1 w-full brand-gradient" />

        <div className="relative px-5 pb-5 pt-6 sm:px-8 sm:pb-7 sm:pt-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-primary/30 bg-primary/15 text-primary shadow-inner">
                <RoleIcon className="h-5 w-5" />
              </div>
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-primary">
                  {document.business_name ?? 'SalesMgt'}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {document.business_address || 'Official End of Day Record'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={copyReference}
              className="group inline-flex items-center gap-2 rounded-xl border border-border/70 bg-surface-sunken/70 px-3 py-2 font-mono text-[11px] text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
              title="Copy report reference"
            >
              <span className="text-foreground/80">{document.reference}</span>
              {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100" />}
            </button>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-2">
            <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider', role.chip)}>
              <RoleIcon className="h-3 w-3" /> {role.label}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-surface-sunken/60 px-2.5 py-1 font-mono text-[10px] text-muted-foreground">
              <Layers className="h-3 w-3" /> {sections.length} sections
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-surface-sunken/60 px-2.5 py-1 font-mono text-[10px] text-muted-foreground">
              <Table2 className="h-3 w-3" /> {formatNumber(totalRows)} rows
            </span>
          </div>

          <h1 className="mt-3 text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            {document.document_name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Role-scoped activity verified for {formatDate(document.report_date)} · {document.branch_name}
          </p>

          <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border/60 bg-border/50 sm:grid-cols-4">
            {[
              { icon: UserRound, label: 'Staff member', value: document.staff_name },
              { icon: BadgeCheck, label: 'Primary role', value: document.staff_position },
              { icon: Building2, label: 'Branch scope', value: document.branch_name },
              { icon: CalendarDays, label: 'Report date', value: formatDate(document.report_date) },
            ].map((item) => (
              <div key={item.label} className="bg-card/95 px-4 py-3.5">
                <div className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                  <item.icon className="h-3 w-3 text-primary/80" /> {item.label}
                </div>
                <p className="mt-1.5 truncate text-sm font-semibold text-foreground" title={item.value}>{item.value}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 font-mono text-[10px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-success" /> Verified record · Generated {formatDateTime(document.generated_at)}
            </span>
            <span className="truncate" title={document.audit_hash}>
              <Fingerprint className="mr-1 inline h-3 w-3" />{document.audit_hash.slice(0, 20)}…
            </span>
          </div>
        </div>
      </div>

      {/* Highlight KPI ribbon */}
      {highlights.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {highlights.map((kpi, index) => (
            <div key={`${kpi.label}-${index}`} className="relative overflow-hidden rounded-2xl border border-border/70 bg-card p-4 shadow-card">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/60 to-transparent" />
              <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{kpi.label}</p>
              <p className={cn('mt-2 font-mono text-xl font-bold tracking-tight sm:text-2xl', index === 0 ? 'text-primary' : 'text-foreground')}>
                {display(kpi.value, kpi.label)}
              </p>
              <p className="mt-1 truncate font-mono text-[9px] uppercase tracking-wider text-muted-foreground/80">{kpi.section}</p>
            </div>
          ))}
        </div>
      )}

      {/* Section navigation rail */}
      <div className="sticky top-2 z-20 rounded-2xl border border-border/70 bg-card/90 p-1.5 shadow-[0_12px_35px_-25px_rgba(0,0,0,0.8)] backdrop-blur-xl">
        <div className="visible-x-scrollbar flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveSection('all')}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-wider transition',
              activeSection === 'all'
                ? 'brand-gradient text-white shadow-sm'
                : 'text-muted-foreground hover:bg-surface-sunken hover:text-foreground',
            )}
          >
            <Layers className="h-3.5 w-3.5" /> All sections
          </button>
          {sections.map((section, index) => (
            <button
              key={`${section.title}-${index}`}
              type="button"
              onClick={() => setActiveSection(index)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-wider transition',
                activeSection === index
                  ? 'brand-gradient text-white shadow-sm'
                  : 'text-muted-foreground hover:bg-surface-sunken hover:text-foreground',
              )}
            >
              <span className={cn('font-mono text-[9px]', activeSection === index ? 'text-white/75' : 'text-primary')}>
                {String(index + 1).padStart(2, '0')}
              </span>
              {section.title}
              <span className={cn('rounded-full px-1.5 py-0.5 text-[9px]', activeSection === index ? 'bg-white/20 text-white' : 'bg-surface-sunken text-muted-foreground')}>
                {formatNumber(section.rows.length)}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Sections */}
      <div className="space-y-4">
        {shownSections.map(({ section, index }) => (
          <EodSectionCard
            key={`${section.title}-${index}`}
            section={section}
            index={index}
            collapsed={Boolean(collapsed[index])}
            onToggle={() => setCollapsed((prev) => ({ ...prev, [index]: !prev[index] }))}
          />
        ))}
      </div>

      {/* Sign-off */}
      <div className="rounded-2xl border border-border/70 bg-card/85 p-5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Certification & Sign-off</p>
          <span className="font-mono text-[10px] text-muted-foreground">Reference {document.reference}</span>
        </div>
        <div className="mt-5 grid gap-6 sm:grid-cols-2">
          <div className="border-t border-dashed border-border pt-2">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Submitted by · {document.staff_name}</p>
            <p className="mt-6 font-mono text-[10px] text-muted-foreground/70">Signature &amp; date</p>
          </div>
          <div className="border-t border-dashed border-border pt-2">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Received by · Management</p>
            <p className="mt-6 font-mono text-[10px] text-muted-foreground/70">Signature &amp; date</p>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2 font-mono text-[9px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><Fingerprint className="h-3 w-3 text-primary" /> Audit hash: {document.audit_hash}</span>
          <Badge variant="outline" className="font-mono text-[9px] uppercase">Role · {document.role_category}</Badge>
        </div>
      </div>
    </div>
  )
}

function EodSectionCard({
  section,
  index,
  collapsed,
  onToggle,
}: {
  section: StaffEodSection
  index: number
  collapsed: boolean
  onToggle: () => void
}) {
  const hasTable = section.columns.length > 0

  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card/90 shadow-card transition hover:border-primary/30">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-surface-sunken/30 px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/15 font-mono text-[11px] font-bold text-primary">
            {String(index + 1).padStart(2, '0')}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold uppercase tracking-wider text-foreground">{section.title}</h2>
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
              {formatNumber(section.kpis.length)} metrics · {formatNumber(section.rows.length)} records
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="gap-1 font-mono text-[10px]">
            <Table2 className="h-3 w-3 text-primary" /> {formatNumber(section.rows.length)}
          </Badge>
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={onToggle} aria-label={collapsed ? 'Expand section' : 'Collapse section'}>
            {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {!collapsed && (
        <div className="space-y-4 p-4 sm:p-5">
          {section.kpis.length > 0 && (
            <div className={cn('grid gap-2', section.kpis.length <= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-3 lg:grid-cols-5')}>
              {section.kpis.map((kpi, kpiIndex) => (
                <div key={`${kpi.label}-${kpiIndex}`} className="rounded-xl border border-border/60 bg-surface-sunken/40 px-3 py-2.5 transition hover:border-primary/30">
                  <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{kpi.label}</p>
                  <p className={cn('mt-1.5 truncate font-mono text-sm font-bold tabular-nums', kpiIndex === 0 ? 'text-primary' : 'text-foreground')} title={display(kpi.value, kpi.label)}>
                    {display(kpi.value, kpi.label)}
                  </p>
                </div>
              ))}
            </div>
          )}

          {hasTable && (
            <div className="overflow-x-auto rounded-xl border border-border/60">
              {section.rows.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-surface-sunken/60 text-muted-foreground">
                    <FileCheck2 className="h-4 w-4" />
                  </div>
                  <p className="text-xs font-medium text-muted-foreground">No records for this section</p>
                  <p className="font-mono text-[10px] text-muted-foreground/70">Nothing was logged for the selected staff and date.</p>
                </div>
              ) : (
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border/60 bg-surface-sunken/70">
                      {section.columns.map((column, colIndex) => (
                        <th
                          key={`${column}-${colIndex}`}
                          className={cn(
                            'whitespace-nowrap px-3 py-2.5 font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground',
                            isNumericColumn(section.rows, colIndex) && 'text-right',
                          )}
                        >
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {section.rows.map((row, rowIndex) => (
                      <tr key={rowIndex} className="transition-colors hover:bg-primary/[0.06]">
                        {section.columns.map((column, colIndex) => {
                          const value = row[column]
                          const numeric = isNumericColumn(section.rows, colIndex)
                          return (
                            <td
                              key={`${column}-${colIndex}`}
                              className={cn(
                                'whitespace-nowrap px-3 py-2.5 text-xs',
                                numeric ? 'text-right font-mono tabular-nums' : '',
                                colIndex === 0 && 'font-semibold text-primary',
                                value === null || value === undefined || value === '' ? 'text-muted-foreground/60' : 'text-foreground/90',
                              )}
                            >
                              {isStatus(value) ? (
                                <StatusBadge status={String(value)} />
                              ) : (
                                display(value, column)
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function isNumericColumn(rows: Array<Record<string, unknown>>, colIndex: number): boolean {
  return rows.length > 0 && rows.every((row) => typeof Object.values(row)[colIndex] === 'number')
}
