import type { ReactNode } from 'react'
import { ViewSwitch } from '@/components/common/view-switch'
import { PremiumRecordCard } from '@/features/staff/staff-record-cards'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { LoadingState } from '@/components/common/loading-state'
import { EmptyState } from '@/components/common/empty-state'
import { cn } from '@/lib/utils'

export interface StaffDataColumn<T> {
  key: string
  label: string
  render: (row: T) => ReactNode
  align?: 'left' | 'right'
}

/** Premium list section with a shared Cards / Table switch used across the Staff module. */
export function StaffDataPanel<T extends { id?: number | string }>({
  title,
  subtitle,
  columns,
  rows,
  viewMode,
  onViewModeChange,
  cardTitle,
  cardSubtitle,
  cardMeta,
  cardFields,
  cardActions,
  emptyTitle = 'No records',
  emptyDescription = 'Nothing to display for this section yet.',
  loading = false,
  headerExtra,
  showSwitch = true,
}: {
  title: string
  subtitle?: string
  columns: Array<StaffDataColumn<T>>
  rows: T[]
  viewMode: 'cards' | 'table'
  onViewModeChange: (mode: 'cards' | 'table') => void
  cardTitle: (row: T) => ReactNode
  cardSubtitle?: (row: T) => ReactNode
  cardMeta?: (row: T) => ReactNode
  cardFields?: (row: T) => Array<{ label: string; value: ReactNode; mono?: boolean; tone?: string }>
  cardActions?: (row: T) => ReactNode
  emptyTitle?: string
  emptyDescription?: string
  loading?: boolean
  headerExtra?: ReactNode
  showSwitch?: boolean
}) {
  return (
    <div className="space-y-3 rounded-2xl border border-border/70 bg-surface-elevated p-4 shadow-[0_14px_40px_-30px_rgba(0,0,0,0.45)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {headerExtra}
          {showSwitch && <ViewSwitch value={viewMode} onChange={onViewModeChange} />}
        </div>
      </div>

      {loading && <LoadingState rows={3} />}
      {!loading && rows.length === 0 && (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      )}

      {!loading && rows.length > 0 && viewMode === 'cards' && (
        <div className="grid gap-3 grid-cols-1 md:grid-cols-2">
          {rows.map((row, index) => (
            <PremiumRecordCard
              key={String(row.id ?? index)}
              title={cardTitle(row)}
              subtitle={cardSubtitle?.(row)}
              meta={cardMeta?.(row)}
              fields={cardFields?.(row)}
              actions={cardActions?.(row)}
            />
          ))}
        </div>
      )}

      {!loading && rows.length > 0 && viewMode === 'table' && (
        <div className="overflow-x-auto rounded-xl border border-border/80 bg-surface-sunken/40">
          <Table>
            <TableHeader>
              <TableRow className="bg-surface-sunken/70">
                {columns.map((column) => (
                  <TableHead
                    key={column.key}
                    className={cn(
                      'whitespace-nowrap font-mono text-[10px] uppercase tracking-wider text-muted-foreground',
                      column.align === 'right' && 'text-right',
                    )}
                  >
                    {column.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, index) => (
                <TableRow key={String(row.id ?? index)} className="hover:bg-surface-sunken/40">
                  {columns.map((column) => (
                    <TableCell key={column.key} className={cn(column.align === 'right' && 'text-right')}>
                      {column.render(row)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
