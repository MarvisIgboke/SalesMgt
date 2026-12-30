import { useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Download, FileImage, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/common/status-badge'
import { StaffPageShell } from '@/features/staff/staff-page-shell'
import { StaffDataPanel } from '@/features/staff/staff-data-panel'
import { useStaffAnalytics } from '@/features/staff/use-staff-analytics'
import type { SaleListItem } from '@/lib/api/endpoints/sales'
import { saleSessionApi } from '@/lib/api/endpoints/shifts'
import { staffApi, type StaffDocument } from '@/lib/api/endpoints/staff'
import { hrApi } from '@/lib/api/endpoints/hr'
import { staffEodApi } from '@/lib/api/endpoints/staff-eod'
import { downloadStaffEodImage, downloadStaffEodPdf } from '@/features/staff/staff-eod-document'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'

const APPROVED = ['completed', 'verified', 'partially_refunded']

export function StaffSalesShiftsPage() {
  const analytics = useStaffAnalytics()
  const navigate = useNavigate()
  const saleRows = (analytics.sales.data?.data ?? []).filter((r: SaleListItem) => APPROVED.includes(r.status))
  const shiftRows = analytics.shifts.data?.data ?? []
  const sessions = useQuery({ queryKey: ['staff-analytics', 'sale-sessions'], queryFn: () => saleSessionApi.list({ per_page: 100 }) })
  const sessionRows = sessions.data?.data ?? []

  return (
    <StaffPageShell
      title="Staff Sales / Shifts"
      description="Sales, shifts and POS sale sessions across the workforce."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
    >
      {({ viewMode, setViewMode }) => (
        <>
          <StaffDataPanel
            title="Sales"
            subtitle={`${saleRows.length} approved sales · ${formatCurrency(saleRows.reduce((s, r) => s + Number(r.total ?? 0), 0))}`}
            rows={saleRows}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span> },
              { key: 'staff', label: 'Staff', render: (r) => r.sales_rep ?? '—' },
              { key: 'date', label: 'Date', render: (r) => formatDateTime(r.created_at) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'total', label: 'Total', align: 'right', render: (r) => formatCurrency(r.total) },
            ]}
            cardTitle={(r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span>}
            cardSubtitle={(r) => `${r.sales_rep ?? 'Staff'} · ${formatDateTime(r.created_at)}`}
            cardMeta={(r) => <span className="font-mono text-sm font-bold text-success">{formatCurrency(r.total)}</span>}
            cardActions={(r) => <Button variant="ghost" size="sm" onClick={() => navigate(`/sales/history/${r.id}`)}>Open</Button>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={analytics.sales.isLoading}
          />

          <StaffDataPanel
            title="Shifts"
            subtitle={`${shiftRows.length} shifts`}
            rows={shiftRows}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span> },
              { key: 'staff', label: 'Opened by', render: (r) => r.user_name ?? '—' },
              { key: 'branch', label: 'Branch', render: (r) => r.branch_name ?? '—' },
              { key: 'opened', label: 'Opened', render: (r) => formatDateTime(r.opened_at) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            cardTitle={(r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span>}
            cardSubtitle={(r) => `${r.branch_name ?? 'Branch'} · ${r.user_name ?? 'Staff'}`}
            cardMeta={(r) => <StatusBadge status={r.status} />}
            cardActions={(r) => <Button variant="ghost" size="sm" onClick={() => navigate(`/staff/shifts/${r.id}`)}>Open</Button>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={analytics.shifts.isLoading}
          />

          <StaffDataPanel
            title="Sale Sessions"
            subtitle={`${sessionRows.length} POS sessions`}
            rows={sessionRows}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span> },
              { key: 'staff', label: 'Staff', render: (r) => r.user_name ?? '—' },
              { key: 'branch', label: 'Branch', render: (r) => r.branch_name ?? '—' },
              { key: 'opened', label: 'Opened', render: (r) => formatDateTime(r.opened_at) },
              { key: 'cash', label: 'Expected cash', align: 'right', render: (r) => formatCurrency(Number(r.expected_cash ?? 0)) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            cardTitle={(r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span>}
            cardSubtitle={(r) => `${r.user_name ?? 'Staff'} · ${r.branch_name ?? 'Branch'}`}
            cardMeta={(r) => <span className="font-mono text-sm font-bold">{formatCurrency(Number(r.expected_cash ?? 0))}</span>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={sessions.isLoading}
          />
        </>
      )}
    </StaffPageShell>
  )
}

export function StaffDocumentsPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const [staffId, setStaffId] = useState('')
  const [title, setTitle] = useState('')
  const [file, setFile] = useState<File | null>(null)

  const members = useQuery({ queryKey: ['staff', 'directory'], queryFn: () => staffApi.list({ per_page: 100 }) })
  const selectedId = staffId ? Number(staffId) : (members.data?.data[0]?.id ?? 0)
  const docs = useQuery({
    queryKey: ['staff', selectedId, 'documents'],
    queryFn: () => staffApi.documents(selectedId),
    enabled: selectedId > 0,
  })
  const hrDocs = useQueries({
    queries: (members.data?.data ?? []).map((m) => ({
      queryKey: ['hr', 'employee', m.id],
      queryFn: () => hrApi.employee(m.id),
    })),
  })
  const allHrDocs = hrDocs.flatMap((q, i) =>
    (q.data?.data.documents ?? []).map((d) => ({ ...d, staff_name: members.data?.data[i]?.name ?? 'Staff' })),
  )

  const upload = useMutation({
    mutationFn: () => staffApi.uploadDocument(selectedId, title, file!),
    onSuccess: () => { toast.success('Document uploaded'); setTitle(''); setFile(null); void queryClient.invalidateQueries({ queryKey: ['staff'] }) },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not upload document'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => staffApi.removeDocument(id),
    onSuccess: () => { toast.success('Document removed'); void queryClient.invalidateQueries({ queryKey: ['staff'] }) },
  })

  return (
    <StaffPageShell
      title="Staff Documents"
      description="Employee files, identification and supporting documents."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
    >
      {({ viewMode, setViewMode }) => (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="grid gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Staff</span>
              <select value={staffId || String(selectedId || '')} onChange={(e) => setStaffId(e.target.value)} className="h-9 w-52 rounded-lg border border-input bg-background px-2 text-xs">
                {(members.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div className="grid flex-1 gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Document title</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. National ID" className="h-9 rounded-lg border border-input bg-background px-3 text-xs" /></div>
            <div className="grid gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">File</span><input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="h-9 text-xs" /></div>
            <Button size="sm" disabled={!title || !file || upload.isPending} onClick={() => upload.mutate()}><Plus className="h-3.5 w-3.5" /> Upload</Button>
          </div>

          <StaffDataPanel
            title="Staff Documents"
            subtitle={`${docs.data?.data.length ?? 0} files for ${members.data?.data.find((m) => m.id === selectedId)?.name ?? 'staff'}`}
            rows={(docs.data?.data ?? []) as StaffDocument[]}
            columns={[
              { key: 'title', label: 'Title', render: (r) => <span className="font-semibold">{r.title}</span> },
              { key: 'type', label: 'Type', render: (r) => r.mime ?? '—' },
              { key: 'date', label: 'Uploaded', render: (r) => r.created_at ? formatDateTime(r.created_at) : '—' },
              { key: 'actions', label: 'Actions', align: 'right', render: (r) => (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => window.open(r.path, '_blank')}><Download className="h-3.5 w-3.5" /> Open</Button>
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={() => remove.mutate(r.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              ) },
            ]}
            cardTitle={(r) => r.title}
            cardSubtitle={(r) => r.original_name ?? r.mime ?? undefined}
            cardActions={(r) => (
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => window.open(r.path, '_blank')}>Open</Button>
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => remove.mutate(r.id)}>Delete</Button>
              </div>
            )}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={docs.isLoading}
            emptyTitle="No documents"
          />

          <StaffDataPanel
            title="HR Employee Files"
            subtitle="Documents uploaded through HR employee profiles"
            rows={allHrDocs}
            columns={[
              { key: 'staff', label: 'Staff', render: (r) => r.staff_name },
              { key: 'name', label: 'Document', render: (r) => r.name },
              { key: 'type', label: 'Type', render: (r) => r.type ?? '—' },
              { key: 'date', label: 'Uploaded', render: (r) => r.uploaded_at ? formatDateTime(r.uploaded_at) : '—' },
              { key: 'open', label: 'File', align: 'right', render: (r) => <Button variant="ghost" size="sm" onClick={() => window.open(r.path, '_blank')}><Download className="h-3.5 w-3.5" /> Open</Button> },
            ]}
            cardTitle={(r) => r.name}
            cardSubtitle={(r) => `${r.staff_name}${r.type ? ` · ${r.type}` : ''}`}
            cardActions={(r) => <Button variant="ghost" size="sm" onClick={() => window.open(r.path, '_blank')}>Open</Button>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={hrDocs.some((q) => q.isLoading)}
            emptyTitle="No HR files"
          />
        </>
      )}
    </StaffPageShell>
  )
}

export function StaffEodReportsPage() {
  const analytics = useStaffAnalytics()
  const [staffId, setStaffId] = useState('')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const staffList = useQuery({ queryKey: ['staff-eod', 'picker'], queryFn: () => staffEodApi.staff() })
  const eod = useQuery({
    queryKey: ['staff-eod', staffId, date],
    queryFn: () => staffEodApi.get({ user_id: staffId ? Number(staffId) : undefined, date }),
  })
  const doc = eod.data?.data
  const rows = doc ? Object.entries(doc).map(([key, value], idx) => ({
    id: idx,
    key,
    label: key.replace(/_/g, ' ').toUpperCase(),
    value: typeof value === 'number' ? formatCurrency(value) : typeof value === 'string' ? value : JSON.stringify(value),
  })) : []

  return (
    <StaffPageShell
      title="EOD / Reports"
      description="End-of-day staff reports with printable PDF and image exports."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      actions={doc ? (
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => downloadStaffEodPdf(doc)}><Download className="h-3.5 w-3.5" /> PDF</Button>
          <Button variant="outline" size="sm" onClick={() => void downloadStaffEodImage(doc)}><FileImage className="h-3.5 w-3.5" /> Image</Button>
        </div>
      ) : undefined}
    >
      {({ viewMode, setViewMode }) => (
        <>
          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="grid gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Staff</span>
              <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="h-9 w-56 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="">My EOD</option>
                {(staffList.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="grid gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Date</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs" /></div>
          </div>

          <StaffDataPanel
            title={`EOD Report · ${formatDate(date)}`}
            subtitle="Report sections and figures"
            rows={rows}
            columns={[
              { key: 'label', label: 'Section', render: (r) => <span className="font-mono text-xs font-semibold text-primary">{r.label}</span> },
              { key: 'value', label: 'Value', render: (r) => r.value },
            ]}
            cardTitle={(r) => <span className="font-mono text-xs font-bold text-primary">{r.label}</span>}
            cardMeta={(r) => <span className="font-mono text-sm font-bold">{r.value}</span>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={eod.isLoading}
            emptyTitle="No EOD report for this date"
          />
        </>
      )}
    </StaffPageShell>
  )
}
