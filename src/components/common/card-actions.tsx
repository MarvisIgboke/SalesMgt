import { useState, type ReactNode } from 'react'
import { MoreVertical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface CardAction {
  label: string
  icon?: ReactNode
  onClick: () => void
  variant?: 'ghost' | 'outline' | 'destructive' | 'secondary'
  loading?: boolean
  disabled?: boolean
}

/** Shows at most three actions inline; the rest live behind a vertical three-dot menu. */
export function CardActions({
  actions,
  className,
}: {
  actions: CardAction[]
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const visible = actions.slice(0, 3)
  const overflow = actions.slice(3)

  const renderInline = (action: CardAction, index: number) => (
    <Button
      key={`${action.label}-${index}`}
      variant={action.variant ?? 'ghost'}
      size="sm"
      loading={action.loading}
      disabled={action.disabled}
      onClick={action.onClick}
    >
      {action.icon}
      {action.label}
    </Button>
  )

  return (
    <div className={cn('flex flex-wrap items-center justify-end gap-1', className)}>
      {visible.map(renderInline)}
      {overflow.length > 0 && (
        <div className="relative">
          <Button
            variant="outline"
            size="sm"
            className="h-9 px-2 shadow-sm"
            aria-label="More actions"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <MoreVertical className="h-4 w-4" />
          </Button>
          {open && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
              <div className="absolute right-0 top-full z-40 mt-1 min-w-52 rounded-xl border border-border bg-surface-elevated p-1 shadow-2xl">
                {overflow.map((action, index) => (
                  <button
                    key={`${action.label}-${index}`}
                    type="button"
                    disabled={action.disabled || action.loading}
                    onClick={() => {
                      setOpen(false)
                      action.onClick()
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-accent disabled:opacity-50',
                      action.variant === 'destructive' && 'text-destructive',
                    )}
                  >
                    {action.icon}
                    {action.label}
                    {action.loading && <span className="ml-auto font-mono text-[10px] text-muted-foreground">…</span>}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
