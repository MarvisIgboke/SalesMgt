import { useEffect, useState } from 'react'
import { Columns3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export interface ColumnDef {
  key: string
  label: string
}

function storageKeyFor(key: string): string {
  return `salesmgt.columns.${key}`
}

/** Persisted per-table column visibility, controlled from the table header. */
export function useColumnVisibility(tableKey: string, columns: ColumnDef[]) {
  const allKeys = columns.map((c) => c.key)
  const [visible, setVisible] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(storageKeyFor(tableKey))
      if (!saved) return allKeys
      const parsed = JSON.parse(saved) as unknown
      if (!Array.isArray(parsed)) return allKeys
      const valid = parsed.filter((k): k is string => typeof k === 'string' && allKeys.includes(k))
      return valid.length > 0 ? valid : allKeys
    } catch {
      return allKeys
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(storageKeyFor(tableKey), JSON.stringify(visible))
    } catch {
      // ignore storage failures
    }
  }, [tableKey, visible])

  const toggle = (key: string) => {
    setVisible((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev // keep at least one column visible
        return prev.filter((k) => k !== key)
      }
      return allKeys.filter((k) => prev.includes(k) || k === key)
    })
  }

  const showAll = () => setVisible(allKeys)
  const hideOptional = () => {
    const required = columns.find((c) => c.key === 'Reference')?.key ?? columns[0]?.key
    setVisible(required ? [required] : allKeys)
  }

  return { visible, toggle, showAll, hideOptional, isVisible: (key: string) => visible.includes(key) }
}

export function ColumnVisibilitySettings({
  columns,
  visibility,
}: {
  columns: ColumnDef[]
  visibility: ReturnType<typeof useColumnVisibility>
}) {
  return (
    <div className="flex justify-end">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
            aria-label="Column visibility settings"
            title="Show / hide table columns"
          >
            <Columns3 className="h-3.5 w-3.5" /> Columns
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel className="font-mono text-[10px] uppercase tracking-wider">
            Visible columns
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {columns.map((column) => (
            <DropdownMenuCheckboxItem
              key={column.key}
              checked={visibility.isVisible(column.key)}
              onCheckedChange={() => visibility.toggle(column.key)}
              onSelect={(event) => event.preventDefault()}
            >
              {column.label}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <div className="flex gap-1 p-1">
            <Button variant="ghost" size="sm" className="h-7 flex-1 text-[10px]" onClick={visibility.showAll}>
              Show all
            </Button>
            <Button variant="ghost" size="sm" className="h-7 flex-1 text-[10px]" onClick={visibility.hideOptional}>
              Minimal
            </Button>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
