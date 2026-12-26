import { LayoutGrid, Table2 } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Segmented Cards / Table switch shared across list sections. */
export function ViewSwitch({ value, onChange }: {
  value: 'cards' | 'table'
  onChange: (value: 'cards' | 'table') => void
}) {
  return (
    <div className="inline-flex items-center gap-1 rounded-xl border border-border/80 bg-surface-sunken/70 p-1" role="group" aria-label="View mode">
      <button
        type="button"
        aria-label="Card view"
        aria-pressed={value === 'cards'}
        onClick={() => onChange('cards')}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-semibold transition-colors',
          value === 'cards' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <LayoutGrid className="h-3.5 w-3.5" /> Cards
      </button>
      <button
        type="button"
        aria-label="Table view"
        aria-pressed={value === 'table'}
        onClick={() => onChange('table')}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-semibold transition-colors',
          value === 'table' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <Table2 className="h-3.5 w-3.5" /> Table
      </button>
    </div>
  )
}
