import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface ChartDatum {
  label: string
  value: number
  color?: string
}

const COLORS = [
  'hsl(var(--primary))',
  'hsl(var(--success))',
  'hsl(var(--warning))',
  'hsl(var(--info))',
  'hsl(var(--destructive))',
  'hsl(var(--secondary-foreground))',
  'hsl(var(--muted-foreground))',
]

function colorAt(index: number, datum: ChartDatum): string {
  return datum.color ?? COLORS[index % COLORS.length]
}

export function ChartCard({
  title,
  subtitle,
  children,
  action,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <section className="rounded-2xl border border-border bg-surface-elevated p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function PieChart({ data, size = 180 }: { data: ChartDatum[]; size?: number }) {
  const total = data.reduce((sum, item) => sum + item.value, 0)
  const radius = size / 2
  const center = size / 2

  if (total <= 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No data to chart.</p>
  }

  const slices = data.map((item, index) => {
    const sweep = (item.value / total) * 360
    const offset = data
      .slice(0, index)
      .reduce((sum, previous) => sum + (previous.value / total) * 360, 0)
    const start = -90 + offset
    const startRad = (start * Math.PI) / 180
    const endRad = ((start + sweep) * Math.PI) / 180
    const x1 = center + radius * Math.cos(startRad)
    const y1 = center + radius * Math.sin(startRad)
    const x2 = center + radius * Math.cos(endRad)
    const y2 = center + radius * Math.sin(endRad)
    const largeArc = sweep > 180 ? 1 : 0

    return {
      path: `M ${center} ${center} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z`,
      color: colorAt(index, item),
      item,
      pct: Math.round((item.value / total) * 100),
    }
  })

  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Revenue share pie chart">
        {slices.map((slice, index) => (
          <path
            key={`${slice.item.label}-${index}`}
            d={slice.path}
            fill={slice.color}
            stroke="hsl(var(--surface))"
            strokeWidth={2}
          >
            <title>{`${slice.item.label}: ${slice.pct}%`}</title>
          </path>
        ))}
        <circle cx={center} cy={center} r={radius * 0.45} fill="hsl(var(--surface-elevated))" />
        <text x={center} y={center - 4} textAnchor="middle" fontSize={10} fill="hsl(var(--muted-foreground))">
          TOTAL
        </text>
        <text x={center} y={center + 12} textAnchor="middle" fontSize={12} fontWeight={700} fill="hsl(var(--foreground))">
          {data.length} groups
        </text>
      </svg>
      <ul className="grid flex-1 gap-1.5">
        {slices.map((slice, index) => (
          <li key={`${slice.item.label}-${index}`} className="flex items-center gap-2 text-xs">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: slice.color }} />
            <span className="min-w-0 flex-1 truncate text-foreground">{slice.item.label}</span>
            <span className="font-mono text-muted-foreground">{slice.pct}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function BarChart({
  data,
  height = 200,
  formatValue = (value: number) => String(value),
}: {
  data: ChartDatum[]
  height?: number
  formatValue?: (value: number) => string
}) {
  const max = Math.max(...data.map((item) => item.value), 1)

  if (data.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No data to chart.</p>
  }

  return (
    <div className="flex items-end gap-2 overflow-x-auto pt-4" style={{ height }}>
      {data.map((item, index) => (
        <div key={`${item.label}-${index}`} className="flex min-w-12 flex-1 flex-col items-center justify-end gap-1.5">
          <span className="font-mono text-[9px] text-muted-foreground">{formatValue(item.value)}</span>
          <div
            className="w-full rounded-t-md transition-all hover:opacity-80"
            style={{
              height: `${Math.max(3, (item.value / max) * (height - 64))}px`,
              background: colorAt(index, item),
            }}
            title={`${item.label}: ${formatValue(item.value)}`}
          />
          <span className="w-full truncate text-center font-mono text-[9px] text-muted-foreground">
            {item.label}
          </span>
        </div>
      ))}
    </div>
  )
}

export function LineChart({
  points,
  height = 180,
  formatValue = (value: number) => String(value),
  labelFormatter = (label: string) => label.slice(5),
}: {
  points: ChartDatum[]
  height?: number
  formatValue?: (value: number) => string
  labelFormatter?: (label: string) => string
}) {
  if (points.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No trend data.</p>
  }

  const width = 640
  const padding = 32
  const max = Math.max(...points.map((point) => point.value), 1)
  const stepX = points.length > 1 ? (width - padding * 2) / (points.length - 1) : 0
  const coords = points.map((point, index) => ({
    x: padding + index * stepX,
    y: height - padding - (point.value / max) * (height - padding * 2),
    point,
  }))

  const line = coords.map((coord) => `${coord.x},${coord.y}`).join(' ')
  const area = `${padding},${height - padding} ${line} ${padding + (points.length - 1) * stepX},${height - padding}`

  return (
    <div className="overflow-x-auto">
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Sales trend line chart">
        <defs>
          <linearGradient id="performance-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
            <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((fraction) => (
          <line
            key={fraction}
            x1={padding}
            x2={width - padding}
            y1={padding + fraction * (height - padding * 2)}
            y2={padding + fraction * (height - padding * 2)}
            stroke="hsl(var(--border))"
            strokeDasharray="4 4"
          />
        ))}
        <polygon points={area} fill="url(#performance-area)" />
        <polyline points={line} fill="none" stroke="hsl(var(--primary))" strokeWidth={2.5} strokeLinejoin="round" />
        {coords.map((coord, index) => (
          <g key={`${coord.point.label}-${index}`}>
            <circle cx={coord.x} cy={coord.y} r={3.5} fill="hsl(var(--primary))" />
            <title>{`${coord.point.label}: ${formatValue(coord.point.value)}`}</title>
            {index % Math.ceil(points.length / 8) === 0 && (
              <text x={coord.x} y={height - 10} textAnchor="middle" fontSize={9} fill="hsl(var(--muted-foreground))">
                {labelFormatter(coord.point.label)}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  )
}

export function cnChart(...classes: Array<string | false | undefined>) {
  return cn(...classes.filter(Boolean) as string[])
}
