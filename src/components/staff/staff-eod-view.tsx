import type { StaffEodDocument, StaffEodSection } from '@/lib/api/endpoints/staff-eod'
import { CardList, ListCard } from '@/components/common/card-list'
import { formatCurrency, formatDate, formatNumber } from '@/lib/utils'

function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') return Number.isInteger(value) ? formatNumber(value) : formatCurrency(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** Print-ready personal EOD with the mandated header, then all staff activity. */
export function StaffEodView({ document }: { document: StaffEodDocument }) {
  return (
    <div className="staff-eod-print mx-auto max-w-5xl space-y-4 bg-card p-6 text-foreground">
      <header className="border-b-2 border-primary/30 pb-4 text-center">
        <p className="font-mono text-lg font-black uppercase tracking-tight">{document.business_name ?? 'SalesMgt'}</p>
        {document.business_address && <p className="mt-1 text-xs text-muted-foreground">{document.business_address}</p>}
        <p className="mt-3 font-mono text-sm font-bold uppercase tracking-[0.18em] text-primary">
          {document.document_name}
        </p>
        <p className="font-mono text-xs text-muted-foreground">{document.branch_name} · {formatDate(document.report_date)}</p>
        <div className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-1 font-mono text-[10px] text-muted-foreground">
          <span>Staff: <strong className="text-foreground">{document.staff_name}</strong></span>
          <span>Position: <strong className="text-foreground">{document.staff_position}</strong></span>
          <span>Reference: <strong className="text-foreground">{document.reference}</strong></span>
        </div>
      </header>

      {document.sections.map((section, index) => (
        <EodSectionView key={`${section.title}-${index}`} section={section} />
      ))}

      <div className="grid grid-cols-2 gap-6 pt-4 font-mono text-[10px] text-muted-foreground">
        <div className="border-t border-border pt-2">Staff signature: ____________________</div>
        <div className="border-t border-border pt-2">Received by (management): ____________</div>
      </div>

      <footer className="border-t border-border pt-3 text-center font-mono text-[9px] text-muted-foreground">
        Audit hash: {document.audit_hash}
      </footer>
    </div>
  )
}

function EodSectionView({ section }: { section: StaffEodSection }) {
  return (
    <section className="space-y-2 break-inside-avoid">
      <h2 className="border-l-2 border-primary pl-2 text-sm font-bold uppercase tracking-wider text-foreground">
        {section.title}
      </h2>
      {section.kpis.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {section.kpis.map((kpi, index) => (
            <div key={`${kpi.label}-${index}`} className="rounded-xl border border-border bg-surface-elevated p-2.5">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{kpi.label}</p>
              <p className="mt-0.5 font-mono text-sm font-bold">{display(kpi.value)}</p>
            </div>
          ))}
        </div>
      )}
      {section.columns.length > 0 && (
        <CardList className="gap-2">
          {section.rows.length === 0 ? (
            <p className="col-span-full text-xs text-muted-foreground">No records</p>
          ) : (
            section.rows.map((row, index) => (
              <ListCard
                key={index}
                title={display(row[section.columns[0]])}
                subtitle={section.columns[1] ? display(row[section.columns[1]]) : undefined}
                fields={section.columns.slice(2).map((column) => ({ label: column, value: display(row[column]) }))}
              />
            ))
          )}
        </CardList>
      )}
    </section>
  )
}
