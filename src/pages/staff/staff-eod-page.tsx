import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileText, Image as ImageIcon, Printer, RefreshCw } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { StaffEodView } from '@/components/staff/staff-eod-view'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { staffEodApi } from '@/lib/api/endpoints/staff-eod'
import { usePermissions } from '@/lib/use-permissions'
import { useAuthStore } from '@/stores/auth'
import { downloadStaffEodImage, downloadStaffEodPdf } from '@/features/staff/staff-eod-document'
import { toast } from '@/components/ui/sonner'
import { formatDate } from '@/lib/utils'

export function StaffEodPage() {
  const { can } = usePermissions()
  const userId = useAuthStore((s) => s.session?.user.id)
  const canViewAll = can('staff_eod.view_all')

  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [staffId, setStaffId] = useState(userId ? String(userId) : '')

  const staff = useQuery({
    queryKey: ['staff-eod', 'people'],
    queryFn: () => staffEodApi.staff(),
    enabled: canViewAll,
  })
  const eod = useQuery({
    queryKey: ['staff-eod', date, staffId],
    queryFn: () => staffEodApi.get({
      date,
      user_id: canViewAll && staffId ? Number(staffId) : undefined,
    }),
  })

  const print = () => {
    const style = window.document.createElement('style')
    style.id = 'staff-eod-print-style'
    style.innerHTML = `@media print { body * { visibility: hidden !important; } .staff-eod-print, .staff-eod-print * { visibility: visible !important; } .staff-eod-print { position: absolute !important; left: 0; top: 0; width: 100%; } @page { margin: 12mm; } }`
    window.document.head.appendChild(style)
    window.print()
    window.setTimeout(() => window.document.getElementById('staff-eod-print-style')?.remove(), 1000)
  }

  const doc = eod.data?.data

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="My End of Day Report"
        description="A personal log of everything you did today — generate, print and hand it in."
      >
        <div className="flex flex-wrap gap-2">
          {doc && (
            <>
              <Button variant="outline" size="sm" onClick={print}><Printer className="h-4 w-4" /> Print</Button>
              <Button variant="outline" size="sm" onClick={() => downloadStaffEodPdf(doc)}><FileText className="h-4 w-4" /> PDF</Button>
              <Button variant="outline" size="sm" onClick={async () => {
                try { await downloadStaffEodImage(doc); toast.success('Report image downloaded') }
                catch { toast.error('Could not export image') }
              }}><ImageIcon className="h-4 w-4" /> Image</Button>
            </>
          )}
        </div>
      </PageHeader>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          {canViewAll && (
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Staff member</Label>
              <select
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
                className="h-9 w-56 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">Select staff</option>
                {(staff.data?.data ?? []).map((person) => (
                  <option key={person.id} value={person.id}>{person.name}{person.position ? ` · ${person.position}` : ''}</option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Date</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 w-40" />
          </div>
          <Button variant="ghost" size="icon-sm" onClick={() => eod.refetch()} disabled={eod.isFetching}>
            <RefreshCw className={eod.isFetching ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
          </Button>
          {doc && <Badge variant="outline" className="ml-auto font-mono text-[10px]">{doc.reference}</Badge>}
        </CardContent>
      </Card>

      {eod.isLoading && <LoadingState rows={5} />}
      {eod.isError && <ErrorState error={eod.error} onRetry={() => eod.refetch()} />}
      {doc && (
        <>
          <p className="px-1 text-xs text-muted-foreground">
            Generated {formatDate(doc.generated_at)} · {doc.sections.reduce((n, section) => n + section.rows.length, 0)} activity rows
          </p>
          <StaffEodView document={doc} />
        </>
      )}
    </div>
  )
}
