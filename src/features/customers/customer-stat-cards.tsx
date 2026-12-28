import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface StatTile {
  label: string
  value: string
  icon: LucideIcon
  tone: string
  hint?: string
}

/** Shared premium stat tiles used by the Customers Hub tab headers. */
export function CustomerStatCards({ stats }: { stats: StatTile[] }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {stats.map((stat) => (
        <div key={stat.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{stat.label}</span>
            <stat.icon className={cn('h-4 w-4', stat.tone)} />
          </div>
          <p className={cn('mt-2 truncate font-mono text-xl font-bold', stat.tone)}>{stat.value}</p>
          {stat.hint && <p className="mt-1 font-mono text-[9px] text-muted-foreground">{stat.hint}</p>}
        </div>
      ))}
    </div>
  )
}
