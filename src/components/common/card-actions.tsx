import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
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
  iconOnly = false,
  inline = false,
}: {
  actions: CardAction[]
  className?: string
  iconOnly?: boolean
  /** Render the popup inside the component instead of a body portal (needed inside modal dialogs). */
  inline?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const [placeAbove, setPlaceAbove] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const visible = iconOnly ? [] : actions.slice(0, 3)
  const overflow = iconOnly ? actions : actions.slice(3)

  useLayoutEffect(() => {
    if (! open) return

    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (! rect) return
      const menuHeight = menuRef.current?.offsetHeight ?? Math.min(overflow.length * 40 + 12, 360)
      const menuWidth = menuRef.current?.offsetWidth ?? 208
      const gap = 6
      const spaceBelow = window.innerHeight - rect.bottom
      const above = spaceBelow < menuHeight + gap && rect.top > spaceBelow
      setPlaceAbove(above)
      const top = above
        ? Math.max(8, rect.top - menuHeight - gap)
        : Math.max(8, Math.min(rect.bottom + gap, window.innerHeight - menuHeight - 8))
      const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8))
      setPosition({ top, left })
    }

    update()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, overflow.length])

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

  const menuItems = overflow.map((action, index) => (
    <button
      key={`${action.label}-${index}`}
      type="button"
      role="menuitem"
      disabled={action.disabled || action.loading}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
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
  ))

  return (
    <div className={cn('flex flex-wrap items-center justify-end gap-1', className)}>
      {visible.map(renderInline)}
      {overflow.length > 0 && (
        <div className="relative" onPointerDown={(event) => event.stopPropagation()}>
          <Button
            ref={triggerRef}
            variant="outline"
            size="sm"
            className="h-9 px-2 shadow-sm"
            aria-label="More actions"
            aria-expanded={open}
            onClick={(event) => {
              event.stopPropagation()
              setOpen((value) => !value)
            }}
          >
            <MoreVertical className="h-4 w-4" />
          </Button>
          {open && inline ? (
            <>
              <div className="fixed inset-0 z-[65]" onClick={(event) => { event.stopPropagation(); setOpen(false) }} aria-hidden />
              <div
                ref={menuRef}
                role="menu"
                onPointerDown={(event) => event.stopPropagation()}
                className={cn(
                  'absolute right-0 z-[70] min-w-52 rounded-xl border border-border bg-surface-elevated p-1 shadow-2xl',
                  placeAbove ? 'bottom-full mb-1' : 'top-full mt-1',
                )}
              >
                {menuItems}
              </div>
            </>
          ) : open && createPortal(
            <>
              <div className="fixed inset-0 z-50" onClick={() => setOpen(false)} aria-hidden />
              <div
                ref={menuRef}
                role="menu"
                style={{ top: position?.top ?? -9999, left: position?.left ?? -9999 }}
                className="fixed z-[60] min-w-52 rounded-xl border border-border bg-surface-elevated p-1 shadow-2xl"
              >
                {menuItems}
              </div>
            </>,
            document.body,
          )}
        </div>
      )}
    </div>
  )
}
