import { useQuery } from '@tanstack/react-query'
import { Megaphone } from 'lucide-react'
import { staffApi } from '@/lib/api/endpoints/staff'
import { cn } from '@/lib/utils'

/** Global announcement ticker shown at the top of every authenticated page. */
export function AnnouncementTicker({ className }: { className?: string }) {
  const { data } = useQuery({
    queryKey: ['announcements', 'ticker'],
    queryFn: () => staffApi.announcements(),
    staleTime: 60_000,
    refetchInterval: 120_000,
  })

  const items = (data?.data ?? [])
    .filter((a) => (a.title ?? a.body ?? '').trim().length > 0)
    .slice(0, 12)

  if (items.length === 0) return null

  const message = items
    .map((a) => {
      const title = (a.title ?? 'Announcement').trim()
      const body = (a.body ?? '').trim()
      return body && body !== title ? `${title}: ${body}` : title
    })
    .join('   •   ')

  return (
    <div
      className={cn(
        'sticky top-16 z-20 flex h-9 items-center overflow-hidden border-b border-primary/20 bg-background/95 text-primary backdrop-blur-xl',
        className,
      )}
      role="status"
      aria-label="Announcements"
    >
      <div className="flex h-full shrink-0 items-center gap-1.5 border-r border-primary/20 bg-primary/15 px-3">
        <Megaphone className="h-3.5 w-3.5" />
        <span className="font-mono text-[9px] font-bold uppercase tracking-wider">Announcements</span>
      </div>
      <div className="group relative flex-1 overflow-hidden">
        <div className="flex min-w-max animate-[marquee_28s_linear_infinite] items-center gap-8 whitespace-nowrap px-4 font-mono text-[11px] group-hover:[animation-play-state:paused]">
          <span>{message}</span>
          <span aria-hidden="true">{message}</span>
        </div>
      </div>
    </div>
  )
}
