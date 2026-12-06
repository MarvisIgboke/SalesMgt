import { useMemo, useState } from 'react'
import { BookOpen, Search, ShieldCheck } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState } from '@/components/common/empty-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { KPI_AREAS, KPI_ENTRIES, type KpiEntry } from './kpi-appendix-data'
import { cn } from '@/lib/utils'

export function KpiAppendixPage() {
  const [search, setSearch] = useState('')
  const [area, setArea] = useState<string>('All')

  const entries = useMemo(() => {
    const term = search.trim().toLowerCase()

    return KPI_ENTRIES.filter((entry) => {
      if (area !== 'All' && entry.area !== area) return false
      if (!term) return true

      return [entry.term, entry.meaning, entry.calculation, entry.shownOn]
        .join(' ')
        .toLowerCase()
        .includes(term)
    })
  }, [search, area])

  const grouped = useMemo(() => {
    const map = new Map<string, KpiEntry[]>()

    entries.forEach((entry) => {
      const list = map.get(entry.area) ?? []
      list.push(entry)
      map.set(entry.area, list)
    })

    return KPI_AREAS.filter((name) => map.has(name)).map((name) => ({
      area: name,
      entries: map.get(name) ?? [],
    }))
  }, [entries])

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="Statistics & KPI Appendix"
        description="Definitions and calculations for every metric shown across SalesMgt."
      >
        <Badge variant="success" className="gap-1">
          <ShieldCheck className="h-3 w-3" />
          Signed-in reference
        </Badge>
      </PageHeader>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <BookOpen className="h-4 w-4 text-primary" />
            How to read this appendix
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>
            Each entry explains what a number means, how it is calculated, and where it appears. Figures are
            scoped by your selected branch and date period where applicable.
          </p>
          <p>
            Amounts are shown in the business currency. A percentage is rounded as described in the entry; small
            cash variances below 0.005 are treated as balanced.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 pt-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search a term, formula or page…"
              className="pl-9"
              aria-label="Search KPI definitions"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {['All', ...KPI_AREAS].map((name) => (
              <Button
                key={name}
                type="button"
                size="sm"
                variant={area === name ? 'default' : 'outline'}
                onClick={() => setArea(name)}
              >
                {name}
              </Button>
            ))}
          </div>

          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            {entries.length} of {KPI_ENTRIES.length} definitions
          </p>
        </CardContent>
      </Card>

      {entries.length === 0 && (
        <EmptyState
          title="No definitions found"
          description="Try a different search term or select another area."
          icon={<Search className="h-6 w-6" />}
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSearch('')
                setArea('All')
              }}
            >
              Reset filters
            </Button>
          }
        />
      )}

      {grouped.map((group) => (
        <section key={group.area} className="space-y-3">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="text-sm font-bold tracking-tight text-foreground">{group.area}</h2>
            <span className="font-mono text-[10px] text-muted-foreground">
              {group.entries.length} metric{group.entries.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="grid gap-3 xl:grid-cols-2">
            {group.entries.map((entry) => (
              <Card
                key={`${group.area}-${entry.term}`}
                className={cn('h-full', entry.calculation.length > 150 && 'xl:col-span-2')}
              >
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold text-foreground">{entry.term}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div>
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Meaning</p>
                    <p className="mt-0.5 leading-relaxed text-foreground">{entry.meaning}</p>
                  </div>
                  <div>
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                      How it is calculated
                    </p>
                    <p className="mt-0.5 font-mono leading-relaxed text-muted-foreground">{entry.calculation}</p>
                  </div>
                  <div>
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Where shown</p>
                    <p className="mt-0.5 text-muted-foreground">{entry.shownOn}</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
