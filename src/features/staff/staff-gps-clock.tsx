import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock3, LogIn, LogOut, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { businessApi } from '@/lib/api/endpoints/business'
import { hrApi } from '@/lib/api/endpoints/hr'
import { captureGps, type GpsCoordinates } from '@/lib/gps'
import { ApiError } from '@/lib/api/errors'
import { toast } from '@/components/ui/sonner'
import { cn } from '@/lib/utils'

/** GPS-enforced clock-in / clock-out pinned to the staff member's branch coordinates. */
export function StaffGpsClock({ staffId, branchIds }: { staffId: number; branchIds: number[] }) {
  const queryClient = useQueryClient()
  const [coords, setCoords] = useState<GpsCoordinates | null>(null)
  const [capturing, setCapturing] = useState(false)

  const branches = useQuery({
    queryKey: ['business', 'branches', 'gps'],
    queryFn: () => businessApi.listBranches({ per_page: 100 }),
  })
  const assignedBranch = (branches.data?.data ?? []).find((b) => branchIds.includes(b.id))
    ?? branches.data?.data?.[0]

  const withGps = async (kind: 'in' | 'out') => {
    setCapturing(true)
    try {
      const position = await captureGps()
      setCoords(position)
      return kind === 'in'
        ? hrApi.checkIn({ user_id: staffId, latitude: position.latitude, longitude: position.longitude })
        : hrApi.checkOut({ user_id: staffId, latitude: position.latitude, longitude: position.longitude })
    } finally {
      setCapturing(false)
    }
  }

  const onSuccess = (kind: 'in' | 'out') => () => {
    toast.success(kind === 'in' ? 'Clocked in at branch location' : 'Clocked out at branch location')
    void queryClient.invalidateQueries({ queryKey: ['hr'] })
    void queryClient.invalidateQueries({ queryKey: ['staff'] })
  }
  const onError = (err: unknown) => {
    toast.error(err instanceof ApiError || err instanceof Error ? err.message : 'Could not record attendance')
  }

  const clockIn = useMutation({ mutationFn: () => withGps('in'), onSuccess: onSuccess('in'), onError })
  const clockOut = useMutation({ mutationFn: () => withGps('out'), onSuccess: onSuccess('out'), onError })

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1.5 rounded-xl border border-border/70 bg-surface-sunken/60 px-2.5 py-1.5 font-mono text-[10px] text-muted-foreground">
        <MapPin className="h-3.5 w-3.5 text-primary" />
        <span>
          {assignedBranch
            ? `${assignedBranch.name}${assignedBranch.latitude != null && assignedBranch.longitude != null
              ? ` · ${Number(assignedBranch.latitude).toFixed(4)}, ${Number(assignedBranch.longitude).toFixed(4)}`
              : ' · GPS not set'}${assignedBranch.allowed_radius_m ? ` · ${assignedBranch.allowed_radius_m}m` : ''}`
            : 'Branch GPS unavailable'}
        </span>
      </div>
      {coords && (
        <span className={cn('font-mono text-[10px] text-success')}>
          <Clock3 className="mr-1 inline h-3 w-3" />
          Device {coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)}
        </span>
      )}
      <Button size="sm" disabled={clockIn.isPending || capturing} onClick={() => clockIn.mutate()}>
        <LogIn className="h-3.5 w-3.5" /> Clock in
      </Button>
      <Button size="sm" variant="outline" disabled={clockOut.isPending || capturing} onClick={() => clockOut.mutate()}>
        <LogOut className="h-3.5 w-3.5" /> Clock out
      </Button>
    </div>
  )
}
