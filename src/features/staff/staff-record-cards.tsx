import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface PremiumRecordCardField {
  label: string
  value: ReactNode
  mono?: boolean
  tone?: string
}

export interface PremiumRecordCardProps {
  title: ReactNode
  subtitle?: ReactNode
  meta?: ReactNode
  fields?: PremiumRecordCardField[]
  actions?: ReactNode
  avatar?: ReactNode
  className?: string
}

/** Premium record card used by list card views across the Staff module. */
export function PremiumRecordCard({ title, subtitle, meta, fields = [], actions, avatar, className }: PremiumRecordCardProps) {
  return (
    <div
      className={cn(
        'group relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-border/70 bg-card p-4 shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_18px_45px_-25px_rgba(0,0,0,0.55)]',
        className,
      )}
    >
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary/70 via-primary/20 to-transparent" />
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          {avatar ? <div className="shrink-0">{avatar}</div> : null}
          <div className="min-w-0">{title}</div>
        </div>
        {meta ? <div className="shrink-0">{meta}</div> : null}
      </div>
      {subtitle ? <div className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</div> : null}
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
      {actions ? (
        <div className="mt-auto flex flex-wrap justify-end gap-1.5 border-t border-border/60 pt-3">
          {actions}
        </div>
      ) : null}
    </div>
  )
}
