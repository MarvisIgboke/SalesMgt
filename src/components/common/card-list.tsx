import type { ReactNode } from 'react'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'

/** Standard page size for every card/list view in the app. */
export const LIST_PAGE_SIZE = 15

/**
 * Responsive grid of item cards. Use with `ListCard` for one consistent
 * list presentation across every page.
 */
export function CardList({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('grid gap-3 sm:grid-cols-2 xl:grid-cols-3', className)}>
      {children}
    </div>
  )
}

export interface ListField {
  label: string
  value: ReactNode
  mono?: boolean
  tone?: string
}

/**
 * A single record rendered as a compact card: header (title/meta/subtitle),
 * a two-column field grid, optional custom body, and an action footer.
 */
export function ListCard({
  title,
  subtitle,
  meta,
  fields = [],
  children,
  actions,
  className,
}: {
  title: ReactNode
  subtitle?: ReactNode
  meta?: ReactNode
  fields?: ListField[]
  children?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <Card className={cn('flex min-w-0 flex-col p-4', className)}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-foreground">{title}</div>
          {subtitle && (
            <div className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</div>
          )}
        </div>
        {meta && <div className="shrink-0 text-right">{meta}</div>}
      </div>

      {fields.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border/60 pt-3">
          {fields.map((field, index) => (
            <div key={`${field.label}-${index}`} className="min-w-0">
              <dt className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                {field.label}
              </dt>
              <dd
                className={cn(
                  'mt-0.5 truncate text-xs text-foreground',
                  field.mono && 'font-mono',
                  field.tone,
                )}
                title={typeof field.value === 'string' ? field.value : undefined}
              >
                {field.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {children}

      {actions && (
        <div className="mt-auto flex flex-wrap justify-end gap-1.5 border-t border-border/60 pt-3">
          {actions}
        </div>
      )}
    </Card>
  )
}
