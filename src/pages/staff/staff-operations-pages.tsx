import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, Download, Eye, FileImage, FileSpreadsheet, FileText, FolderOpen, Image as ImageIcon, Layers, Plus, Printer, Search, ShieldCheck, Table2, Trash2, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CardActions } from '@/components/common/card-actions'
import { Pagination } from '@/components/common/pagination'
import { EmptyState } from '@/components/common/empty-state'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { StatusBadge } from '@/components/common/status-badge'
import { StaffPageShell } from '@/features/staff/staff-page-shell'
import { StaffDataPanel } from '@/features/staff/staff-data-panel'
import { usePagedRows } from '@/features/staff/use-paged-rows'
import { exportEngagementExcel, exportEngagementPdf, printEngagementReport, type EngagementExportConfig } from '@/features/staff/engagement-export'
import { exportActivityExcel, exportActivityPdf, printActivityReport, type ActivityExportConfig } from '@/features/staff/staff-activity-export'
import { StaffActivityDetailsModal, type ActivityKind } from '@/features/staff/staff-activity-details-modal'
import { usePermissions } from '@/lib/use-permissions'
import { useStaffAnalytics } from '@/features/staff/use-staff-analytics'
import type { SaleListItem } from '@/lib/api/endpoints/sales'
import type { SaleSessionSummary, Shift } from '@/lib/api/endpoints/shifts'
import { staffActivityApi } from '@/lib/api/endpoints/staff-activity'
import { staffApi, type StaffDocument } from '@/lib/api/endpoints/staff'
import { staffEodApi } from '@/lib/api/endpoints/staff-eod'
import { downloadStaffEodImage, downloadStaffEodPdf } from '@/features/staff/staff-eod-document'
import { StaffEodView } from '@/components/staff/staff-eod-view'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'

export function StaffSalesShiftsPage() {
  const analytics = useStaffAnalytics()
  const { can } = usePermissions()
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [staffFilter, setStaffFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [detail, setDetail] = useState<{ kind: ActivityKind; id: number } | null>(null)

  const params = {
    from: from || undefined,
    to: to || undefined,
    user_id: staffFilter ? Number(staffFilter) : undefined,
  }
  const members = useQuery({ queryKey: ['staff', 'directory'], queryFn: () => staffApi.list({ per_page: 100 }), enabled: can('staff.view') })
  const sales = useQuery({
    queryKey: ['staff', 'activity', 'sales', from, to, staffFilter],
    queryFn: () => staffActivityApi.sales(params),
    placeholderData: (prev) => prev,
  })
  const shifts = useQuery({
    queryKey: ['staff', 'activity', 'shifts', from, to, staffFilter],
    queryFn: () => staffActivityApi.shifts(params),
    placeholderData: (prev) => prev,
  })
  const sessions = useQuery({
    queryKey: ['staff', 'activity', 'sessions', from, to, staffFilter],
    queryFn: () => staffActivityApi.sessions(params),
    placeholderData: (prev) => prev,
  })

  const matchesSearch = (text: Array<string | null | undefined>) => {
    const term = search.trim().toLowerCase()
    if (!term) return true
    return text.some((v) => (v ?? '').toLowerCase().includes(term))
  }
  const saleRows: SaleListItem[] = (sales.data?.data ?? []).filter((r) =>
    matchesSearch([r.reference, r.sales_rep, r.customer_name, r.branch_name]),
  )
  const shiftRows: Shift[] = (shifts.data?.data ?? []).filter((r) =>
    (!statusFilter || r.status === statusFilter) &&
    matchesSearch([r.reference, r.user_name, r.branch_name]),
  )
  const sessionRows: SaleSessionSummary[] = (sessions.data?.data ?? []).filter((r) =>
    (!statusFilter || r.status === statusFilter) &&
    matchesSearch([r.reference, r.user_name, r.branch_name, r.shift_reference]),
  )

  const salePage = usePagedRows(saleRows)
  const shiftPage = usePagedRows(shiftRows)
  const sessionPage = usePagedRows(sessionRows)
  const ribbon = [
    { label: 'Total Sales Amount', value: formatCurrency(saleRows.reduce((s, r) => s + Number(r.total ?? 0), 0)), hint: 'Approved sales value', icon: FileText, tone: 'text-success' },
    { label: 'Total Sales Count', value: formatNumber(saleRows.length), hint: 'Completed transactions', icon: FileSpreadsheet, tone: 'text-primary' },
    { label: 'Total Shifts', value: formatNumber(shiftRows.length), hint: 'Opened staff shifts', icon: Users, tone: 'text-info' },
    { label: 'Total Sale Sessions', value: formatNumber(sessionRows.length), hint: 'POS sale sessions', icon: FolderOpen, tone: 'text-warning' },
  ]
  const staffLabel = staffFilter ? (members.data?.data.find((m) => String(m.id) === staffFilter)?.name ?? 'Selected staff') : 'All staff'
  const exportConfig: ActivityExportConfig = {
    title: 'Staff Sales / Shifts',
    filename: 'staff-sales-shifts',
    filters: [
      { label: 'From', value: from || 'Start' },
      { label: 'To', value: to || 'Today' },
      { label: 'Staff', value: staffLabel },
      { label: 'Status', value: statusFilter || 'All' },
      { label: 'Search', value: search.trim() || '—' },
    ],
    stats: ribbon.map((r) => ({ label: r.label, value: r.value })),
    sections: [
      {
        title: 'Approved Sales',
        headers: ['Reference', 'Staff', 'Customer', 'Branch', 'Date', 'Status', 'Total'],
        rows: saleRows.map((r) => [
          r.reference, r.sales_rep ?? '', r.customer_name ?? 'Walk-in', r.branch_name ?? '',
          r.created_at ? formatDateTime(r.created_at) : '', r.status, formatCurrency(r.total),
        ]),
      },
      {
        title: 'Shifts',
        headers: ['Reference', 'Opened by', 'Branch', 'Opened', 'Closed', 'Opening cash', 'Expected cash', 'Status'],
        rows: shiftRows.map((r) => [
          r.reference ?? '', r.user_name ?? '', r.branch_name ?? '',
          r.opened_at ? formatDateTime(r.opened_at) : '', r.closed_at ? formatDateTime(r.closed_at) : '',
          formatCurrency(Number(r.opening_cash ?? 0)), formatCurrency(Number(r.expected_cash ?? 0)), r.status,
        ]),
      },
      {
        title: 'Sale Sessions',
        headers: ['Reference', 'Staff', 'Branch', 'Opened', 'Expected cash', 'Status'],
        rows: sessionRows.map((r) => [
          r.reference, r.user_name ?? '', r.branch_name ?? '',
          r.opened_at ? formatDateTime(r.opened_at) : '', formatCurrency(Number(r.expected_cash ?? 0)), r.status,
        ]),
      },
    ],
  }
  const reset = () => { setFrom(''); setTo(''); setStaffFilter(''); setStatusFilter(''); setSearch('') }
  const refButton = (id: number, kind: ActivityKind, reference: string) => (
    <button type="button" onClick={() => setDetail({ kind, id })} className="font-mono text-xs font-bold text-primary hover:underline">
      {reference}
    </button>
  )
  const detailsButton = (id: number, kind: ActivityKind) => (
    <Button variant="ghost" size="sm" onClick={() => setDetail({ kind, id })}><Eye className="h-3.5 w-3.5" /> Details</Button>
  )
  return (
    <>
    <StaffPageShell
      title="Staff Sales / Shifts"
      description="Sales, shifts and POS sale sessions across the workforce."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      defaultViewMode="table"
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {ribbon.map((card) => (
            <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 font-mono text-xl font-bold', card.tone)}>
                {sales.isLoading || shifts.isLoading || sessions.isLoading ? '—' : card.value}
              </p>
              <p className="mt-1 font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
      actions={
        <CardActions iconOnly actions={[
          { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => printActivityReport(exportConfig) },
          { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => exportActivityPdf(exportConfig) },
          { label: 'Excel', icon: <FileSpreadsheet className="h-3.5 w-3.5" />, onClick: () => void exportActivityExcel(exportConfig) },
        ]} />
      }
    >
      {({ viewMode, setViewMode }) => (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">From</span>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40 text-xs" />
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">To</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40 text-xs" />
            </div>
            {can('staff.view') && (
              <div className="grid min-w-44 flex-1 gap-1">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Staff</span>
                <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs">
                  <option value="">All staff</option>
                  {(members.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            )}
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Status</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="">All statuses</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
              </select>
            </div>
            <div className="grid min-w-44 flex-1 gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Search</span>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Reference, staff or branch" className="h-9 pl-8 text-xs" />
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => { setFrom(localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1))); setTo(localDate(new Date())) }}>This month</Button>
            <Button variant="outline" size="sm" onClick={reset}>All dates</Button>
          </div>

          <Tabs defaultValue="sales">
            <div className="visible-x-scrollbar overflow-x-auto rounded-xl border border-border bg-surface-elevated px-2 pt-2">
              <TabsList className="w-max min-w-full justify-start">
                <TabsTrigger value="sales">Approved Sales <span className="ml-1.5 rounded-full bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{formatNumber(saleRows.length)}</span></TabsTrigger>
                <TabsTrigger value="shifts">Shifts <span className="ml-1.5 rounded-full bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{formatNumber(shiftRows.length)}</span></TabsTrigger>
                <TabsTrigger value="sessions">Sale Sessions <span className="ml-1.5 rounded-full bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{formatNumber(sessionRows.length)}</span></TabsTrigger>
              </TabsList>
            </div>

          <TabsContent value="sales" className="m-0 space-y-3">
          <StaffDataPanel
            title="Approved Sales"
            subtitle={`${saleRows.length} approved sales · ${formatCurrency(saleRows.reduce((s, r) => s + Number(r.total ?? 0), 0))}`}
            rows={salePage.pagedRows}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => refButton(r.id, 'sale', r.reference) },
              { key: 'staff', label: 'Staff', render: (r) => r.sales_rep ?? '—' },
              { key: 'customer', label: 'Customer', render: (r) => r.customer_name ?? 'Walk-in' },
              { key: 'branch', label: 'Branch', render: (r) => r.branch_name ?? '—' },
              { key: 'date', label: 'Date', render: (r) => r.created_at ? formatDateTime(r.created_at) : '—' },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'total', label: 'Total', align: 'right', render: (r) => <span className="font-mono font-bold text-success">{formatCurrency(r.total)}</span> },
              { key: 'actions', label: 'Actions', align: 'right', render: (r) => detailsButton(r.id, 'sale') },
            ]}
            cardTitle={(r) => refButton(r.id, 'sale', r.reference)}
            cardSubtitle={(r) => `${r.sales_rep ?? 'Staff'} · ${r.created_at ? formatDateTime(r.created_at) : '—'}`}
            cardMeta={(r) => <span className="font-mono text-sm font-bold text-success">{formatCurrency(r.total)}</span>}
            cardFields={(r) => [
              { label: 'Customer', value: r.customer_name ?? 'Walk-in' },
              { label: 'Branch', value: r.branch_name ?? '—' },
              { label: 'Status', value: r.status },
            ]}
            cardActions={(r) => detailsButton(r.id, 'sale')}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={sales.isLoading}
            emptyTitle="No approved sales"
          />
          <Pagination page={salePage.page} lastPage={salePage.lastPage} total={saleRows.length} totalLabel="sales" onPageChange={salePage.onPageChange} />
          </TabsContent>

          <TabsContent value="shifts" className="m-0 space-y-3">
          <StaffDataPanel
            title="Shifts"
            subtitle={`${shiftRows.length} shifts`}
            rows={shiftPage.pagedRows}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => refButton(r.id, 'shift', r.reference ?? `#${r.id}`) },
              { key: 'staff', label: 'Opened by', render: (r) => r.user_name ?? '—' },
              { key: 'branch', label: 'Branch', render: (r) => r.branch_name ?? '—' },
              { key: 'opened', label: 'Opened', render: (r) => r.opened_at ? formatDateTime(r.opened_at) : '—' },
              { key: 'closed', label: 'Closed', render: (r) => r.closed_at ? formatDateTime(r.closed_at) : '—' },
              { key: 'cash', label: 'Expected cash', align: 'right', render: (r) => formatCurrency(Number(r.expected_cash ?? 0)) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'actions', label: 'Actions', align: 'right', render: (r) => detailsButton(r.id, 'shift') },
            ]}
            cardTitle={(r) => refButton(r.id, 'shift', r.reference ?? `#${r.id}`)}
            cardSubtitle={(r) => `${r.branch_name ?? 'Branch'} · ${r.user_name ?? 'Staff'}`}
            cardMeta={(r) => <StatusBadge status={r.status} />}
            cardFields={(r) => [
              { label: 'Opened', value: r.opened_at ? formatDateTime(r.opened_at) : '—' },
              { label: 'Closed', value: r.closed_at ? formatDateTime(r.closed_at) : '—' },
              { label: 'Expected cash', value: formatCurrency(Number(r.expected_cash ?? 0)) },
            ]}
            cardActions={(r) => detailsButton(r.id, 'shift')}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={shifts.isLoading}
            emptyTitle="No shifts"
          />
          <Pagination page={shiftPage.page} lastPage={shiftPage.lastPage} total={shiftRows.length} totalLabel="shifts" onPageChange={shiftPage.onPageChange} />
          </TabsContent>

          <TabsContent value="sessions" className="m-0 space-y-3">
          <StaffDataPanel
            title="Sale Sessions"
            subtitle={`${sessionRows.length} POS sessions`}
            rows={sessionPage.pagedRows}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => refButton(r.id, 'session', r.reference) },
              { key: 'staff', label: 'Staff', render: (r) => r.user_name ?? '—' },
              { key: 'branch', label: 'Branch', render: (r) => r.branch_name ?? '—' },
              { key: 'opened', label: 'Opened', render: (r) => r.opened_at ? formatDateTime(r.opened_at) : '—' },
              { key: 'cash', label: 'Expected cash', align: 'right', render: (r) => formatCurrency(Number(r.expected_cash ?? 0)) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'actions', label: 'Actions', align: 'right', render: (r) => detailsButton(r.id, 'session') },
            ]}
            cardTitle={(r) => refButton(r.id, 'session', r.reference)}
            cardSubtitle={(r) => `${r.user_name ?? 'Staff'} · ${r.branch_name ?? 'Branch'}`}
            cardMeta={(r) => <span className="font-mono text-sm font-bold">{formatCurrency(Number(r.expected_cash ?? 0))}</span>}
            cardFields={(r) => [
              { label: 'Opened', value: r.opened_at ? formatDateTime(r.opened_at) : '—' },
              { label: 'Closed', value: r.closed_at ? formatDateTime(r.closed_at) : '—' },
              { label: 'Status', value: r.status },
            ]}
            cardActions={(r) => detailsButton(r.id, 'session')}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={sessions.isLoading}
            emptyTitle="No POS sessions"
          />
          <Pagination page={sessionPage.page} lastPage={sessionPage.lastPage} total={sessionRows.length} totalLabel="sessions" onPageChange={sessionPage.onPageChange} />
          </TabsContent>
          </Tabs>
        </>
      )}
    </StaffPageShell>

    <StaffActivityDetailsModal detail={detail} onClose={() => setDetail(null)} />
    </>
  )
}

export function StaffDocumentsPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const { can } = usePermissions()
  const canManage = can('staff.edit') || can('hr.manage')
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [from, setFrom] = useState(() => localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [to, setTo] = useState(() => localDate(new Date()))
  const [staffFilter, setStaffFilter] = useState('')
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [detailId, setDetailId] = useState<number | null>(null)
  const [uploadStaffId, setUploadStaffId] = useState('')
  const [title, setTitle] = useState('')
  const [file, setFile] = useState<File | null>(null)

  const params = {
    user_id: staffFilter ? Number(staffFilter) : undefined,
    from: from || undefined,
    to: to || undefined,
    search: search.trim() || undefined,
  }
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['staff', 'documents'] })
  const members = useQuery({ queryKey: ['staff', 'directory'], queryFn: () => staffApi.list({ per_page: 100 }), enabled: can('staff.view') })
  const docs = useQuery({
    queryKey: ['staff', 'documents', 'all', from, to, staffFilter, search],
    queryFn: () => staffApi.allDocuments(params),
    placeholderData: (prev) => prev,
  })
  const summary = useQuery({
    queryKey: ['staff', 'documents', 'summary', from, to, staffFilter, search],
    queryFn: () => staffApi.documentsSummary(params),
    placeholderData: (prev) => prev,
  })

  const upload = useMutation({
    mutationFn: () => staffApi.uploadDocument(Number(uploadStaffId), title.trim(), file!),
    onSuccess: () => {
      toast.success('Document uploaded'); setTitle(''); setFile(null); setModalOpen(false)
      reload(); void queryClient.invalidateQueries({ queryKey: ['staff', Number(uploadStaffId), 'documents'] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not upload document'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => staffApi.removeDocument(id),
    onSuccess: () => { toast.success('Document removed'); setDetailId(null); reload() },
  })

  const rows = (docs.data?.data ?? []) as StaffDocument[]
  const { page, lastPage, pagedRows, onPageChange } = usePagedRows(rows)
  const detailRow = rows.find((r) => r.id === detailId)
  const stats = summary.data?.data
  const ribbon = [
    { label: 'Total Documents', value: formatNumber(stats?.total_documents ?? 0), hint: 'Files in selected range', icon: FolderOpen, tone: 'text-primary' },
    { label: 'Total Staff With Documents', value: formatNumber(stats?.total_staff_with_documents ?? 0), hint: 'Employees with files', icon: Users, tone: 'text-info' },
    { label: 'Total Images', value: formatNumber(stats?.total_images ?? 0), hint: 'Photo & scan files', icon: ImageIcon, tone: 'text-success' },
    { label: 'Total PDF & Other', value: formatNumber(stats?.total_other_documents ?? 0), hint: 'PDF, Excel & documents', icon: FileText, tone: 'text-warning' },
  ]
  const sizeLabel = (size?: number | null) => {
    if (!size) return '—'
    if (size < 1024) return `${size} B`
    if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
    return `${(size / (1024 * 1024)).toFixed(1)} MB`
  }
  const fileUrl = (r: StaffDocument) => r.url ?? r.path
  const exportConfig: EngagementExportConfig = {
    title: 'Staff Documents',
    filename: 'staff-documents',
    sheetName: 'Documents',
    filters: [
      { label: 'From', value: from || 'Start' },
      { label: 'To', value: to || 'Today' },
      { label: 'Staff', value: staffFilter ? (members.data?.data.find((m) => String(m.id) === staffFilter)?.name ?? 'Selected staff') : 'All staff' },
      { label: 'Search', value: search.trim() || '—' },
    ],
    stats: ribbon.map((r) => ({ label: r.label, value: r.value })),
    headers: ['Staff', 'Title', 'Original file', 'Type', 'Size', 'Uploaded'],
    rowValues: (r) => [
      (r as StaffDocument).staff_name ?? '—', (r as StaffDocument).title, (r as StaffDocument).original_name ?? '',
      (r as StaffDocument).mime ?? '', sizeLabel((r as StaffDocument).size),
      (r as StaffDocument).created_at ? formatDateTime((r as StaffDocument).created_at!) : '',
    ],
  }

  return (
    <>
    <StaffPageShell
      title="Staff Documents"
      description="Employee files, identification and supporting documents."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {ribbon.map((card) => (
            <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 font-mono text-xl font-bold', card.tone)}>
                {summary.isLoading ? '—' : card.value}
              </p>
              <p className="mt-1 font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {canManage && <Button size="sm" onClick={() => setModalOpen(true)}><Plus className="h-3.5 w-3.5" /> Upload document</Button>}
          <CardActions iconOnly actions={[
            { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => printEngagementReport(rows, exportConfig) },
            { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => exportEngagementPdf(rows, exportConfig) },
            { label: 'Excel', icon: <FileSpreadsheet className="h-3.5 w-3.5" />, onClick: () => void exportEngagementExcel(rows, exportConfig) },
          ]} />
        </div>
      }
    >
      {({ viewMode, setViewMode }) => (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">From</span>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40 text-xs" />
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">To</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40 text-xs" />
            </div>
            {can('staff.view') && (
              <div className="grid min-w-52 flex-1 gap-1">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Staff</span>
                <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs">
                  <option value="">All staff</option>
                  {(members.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            )}
            <div className="grid min-w-52 flex-1 gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Search</span>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Title or file name" className="h-9 pl-8 text-xs" />
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => { setFrom(localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1))); setTo(localDate(new Date())); setStaffFilter(''); setSearch('') }}>This month</Button>
          </div>

          <StaffDataPanel
            title="Staff Documents"
            subtitle={`${rows.length} files · ${stats?.total_staff_with_documents ?? 0} staff with documents`}
            rows={pagedRows}
            columns={[
              { key: 'staff', label: 'Staff', render: (r) => r.staff_name ?? '—' },
              { key: 'title', label: 'Title', render: (r) => (
                <button type="button" onClick={() => setDetailId(r.id)} className="text-left font-semibold text-primary hover:underline">{r.title}</button>
              ) },
              { key: 'file', label: 'Original file', render: (r) => <span className="block w-48 truncate text-xs text-muted-foreground" title={r.original_name ?? ''}>{r.original_name || '—'}</span> },
              { key: 'type', label: 'Type', render: (r) => <Badge variant="outline">{r.mime ?? '—'}</Badge> },
              { key: 'size', label: 'Size', align: 'right', render: (r) => sizeLabel(r.size) },
              { key: 'date', label: 'Uploaded', render: (r) => r.created_at ? formatDateTime(r.created_at) : '—' },
              { key: 'actions', label: 'Actions', align: 'right', render: (r) => (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setDetailId(r.id)}><Eye className="h-3.5 w-3.5" /> Details</Button>
                  <a href={fileUrl(r)} target="_blank" rel="noreferrer">
                    <Button variant="ghost" size="sm"><Download className="h-3.5 w-3.5" /> Open</Button>
                  </a>
                  {canManage && <Button variant="ghost" size="sm" className="text-destructive" onClick={() => remove.mutate(r.id)}><Trash2 className="h-3.5 w-3.5" /></Button>}
                </div>
              ) },
            ]}
            cardTitle={(r) => (
              <button type="button" onClick={() => setDetailId(r.id)} className="text-left font-semibold text-primary hover:underline">{r.title}</button>
            )}
            cardSubtitle={(r) => `${r.staff_name ?? 'Staff'}${r.created_at ? ` · ${formatDateTime(r.created_at)}` : ''}`}
            cardMeta={(r) => <Badge variant="outline">{sizeLabel(r.size)}</Badge>}
            cardFields={(r) => [
              { label: 'Original file', value: r.original_name ?? '—' },
              { label: 'Type', value: r.mime ?? '—' },
              { label: 'Size', value: sizeLabel(r.size) },
            ]}
            cardActions={(r) => (
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => setDetailId(r.id)}>Details</Button>
                <a href={fileUrl(r)} target="_blank" rel="noreferrer"><Button variant="ghost" size="sm">Open</Button></a>
                {canManage && <Button variant="ghost" size="sm" className="text-destructive" onClick={() => remove.mutate(r.id)}>Delete</Button>}
              </div>
            )}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={docs.isLoading}
            emptyTitle="No documents"
          />
          <Pagination page={page} lastPage={lastPage} total={rows.length} totalLabel="documents" onPageChange={onPageChange} />
        </>
      )}
    </StaffPageShell>

    <Dialog open={modalOpen} onOpenChange={(open) => { if (!open) { setModalOpen(false); setTitle(''); setFile(null); setUploadStaffId('') } }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader className="flex-row items-center justify-between">
          <div>
            <DialogTitle>Upload staff document</DialogTitle>
            <DialogDescription>Attach an image, PDF, Excel or Word document to a staff member.</DialogDescription>
          </div>
          <button type="button" aria-label="Close" onClick={() => setModalOpen(false)} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </DialogHeader>
        <div className="grid gap-3 py-2">
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">Staff</span>
            <select value={uploadStaffId} onChange={(e) => setUploadStaffId(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
              <option value="">Select staff</option>
              {(members.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">Document title</span>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. National ID" />
          </div>
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">File (Image, PDF, Excel, Word · max 10MB)</span>
            <input
              type="file"
              accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="h-10 rounded-lg border border-input bg-background px-3 py-2 text-xs"
            />
            {file && <p className="font-mono text-[10px] text-muted-foreground">{file.name} · {sizeLabel(file.size)}</p>}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={!uploadStaffId || !title.trim() || !file || upload.isPending} onClick={() => upload.mutate()}>
              <Plus className="h-3.5 w-3.5" /> Upload
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={detailId !== null} onOpenChange={(open) => { if (!open) setDetailId(null) }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        {detailRow && (
          <>
            <DialogHeader className="space-y-2 border-b border-border/70 pb-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
                <div className="min-w-0">
                  <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Document details</span>
                  <DialogTitle className="mt-1 text-lg leading-tight">{detailRow.title}</DialogTitle>
                  <DialogDescription>{detailRow.staff_name ?? 'Staff'} · Uploaded {detailRow.created_at ? formatDateTime(detailRow.created_at) : '—'}</DialogDescription>
                </div>
                <Badge variant="outline">{detailRow.mime ?? 'File'}</Badge>
              </div>
            </DialogHeader>
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-surface-sunken/40 p-3 sm:grid-cols-4">
                {[
                  { label: 'Staff', value: detailRow.staff_name ?? '—' },
                  { label: 'Original file', value: detailRow.original_name ?? '—' },
                  { label: 'Size', value: sizeLabel(detailRow.size) },
                  { label: 'Type', value: detailRow.mime ?? '—' },
                ].map((m) => (
                  <div key={m.label} className="min-w-0">
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{m.label}</p>
                    <p className="mt-1 truncate text-xs font-medium" title={m.value}>{m.value}</p>
                  </div>
                ))}
              </div>
              {detailRow.mime?.startsWith('image/') && (
                <img src={fileUrl(detailRow)} alt={detailRow.title} className="max-h-96 w-full rounded-xl border border-border/70 object-contain" />
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <a href={fileUrl(detailRow)} target="_blank" rel="noreferrer">
                  <Button size="sm"><Download className="h-3.5 w-3.5" /> Open / Preview</Button>
                </a>
                {canManage && (
                  <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(detailRow.id)}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
    </>
  )
}

export function StaffEodReportsPage() {
  const analytics = useStaffAnalytics()
  const { can } = usePermissions()
  const queryClient = useQueryClient()
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [staffId, setStaffId] = useState('')
  const [date, setDate] = useState(() => localDate(new Date()))
  const [note, setNote] = useState('')
  const canViewAll = can('staff_eod.view_all')
  const staffList = useQuery({ queryKey: ['staff-eod', 'picker'], queryFn: () => staffEodApi.staff(), enabled: canViewAll })
  const eod = useQuery({
    queryKey: ['staff-eod', staffId, date],
    queryFn: () => staffEodApi.get({ user_id: staffId ? Number(staffId) : undefined, date }),
    placeholderData: (prev) => prev,
  })
  const doc = eod.data?.data
  useEffect(() => { setNote(doc?.note ?? '') }, [doc?.note, doc?.reference])
  const saveNote = useMutation({
    mutationFn: () => staffEodApi.saveNote({ user_id: staffId ? Number(staffId) : undefined, date, note }),
    onSuccess: () => { toast.success('EOD note saved'); void queryClient.invalidateQueries({ queryKey: ['staff-eod'] }) },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not save note'),
  })
  const rows = doc?.sections.reduce((sum, section) => sum + section.rows.length, 0) ?? 0
  const metrics = doc?.sections.reduce((sum, section) => sum + section.kpis.length, 0) ?? 0
  const ribbon = [
    { label: 'Report Sections', value: formatNumber(doc?.sections.length ?? 0), hint: `Role · ${doc?.role_category ?? '—'}`, icon: Layers, tone: 'text-primary' },
    { label: 'Recorded Rows', value: formatNumber(rows), hint: 'Activity lines in report', icon: Table2, tone: 'text-info' },
    { label: 'Metrics Tracked', value: formatNumber(metrics), hint: 'Role-specific KPIs', icon: Activity, tone: 'text-warning' },
    { label: 'Audit Integrity', value: doc ? 'Verified' : '—', hint: doc ? doc.reference : 'Awaiting report', icon: ShieldCheck, tone: 'text-success' },
  ]

  return (
    <StaffPageShell
      title="EOD / Reports"
      description="Executive, role-scoped end-of-day reports with verified metrics and print-ready exports."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      showViewSwitch={false}
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {ribbon.map((card) => (
            <div key={card.label} className="relative overflow-hidden rounded-2xl border border-border/70 bg-card p-4 shadow-card">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent" />
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 font-mono text-xl font-bold tracking-tight', card.tone)}>
                {eod.isLoading ? '—' : card.value}
              </p>
              <p className="mt-1 truncate font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
      actions={doc ? (
        <CardActions iconOnly actions={[
          { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => window.print() },
          { label: 'PDF', icon: <Download className="h-3.5 w-3.5" />, onClick: () => downloadStaffEodPdf(doc) },
          { label: 'Image', icon: <FileImage className="h-3.5 w-3.5" />, onClick: () => void downloadStaffEodImage(doc) },
        ]} />
      ) : undefined}
    >
      {() => (
        <>
          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border/70 bg-card/90 p-4 shadow-card backdrop-blur">
            <div className="grid min-w-60 flex-1 gap-1">
              <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Staff &amp; role</span>
              <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="h-10 rounded-xl border border-input bg-background px-3 text-xs">
                <option value="">My EOD</option>
                {canViewAll && (staffList.data?.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}{s.position ? ` · ${s.position}` : ''}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Report date</span>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10 w-44 text-xs" />
            </div>
            <Button variant="outline" size="sm" className="h-10" onClick={() => setDate(localDate(new Date()))}>Today</Button>
            <Button variant="outline" size="sm" className="h-10" onClick={() => { const d = new Date(); d.setDate(d.getDate() - 1); setDate(localDate(d)) }}>Yesterday</Button>
            {doc && (
              <div className="ml-auto hidden items-center gap-2 font-mono text-[10px] text-muted-foreground lg:flex">
                <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary">{doc.staff_position}</Badge>
                <span>{formatNumber(doc.sections.length)} sections</span>
              </div>
            )}
          </div>

          {eod.isLoading && (
            <div className="space-y-4">
              <div className="shimmer h-72 rounded-3xl border border-border/70 bg-card" />
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                {[0, 1, 2, 3].map((i) => <div key={i} className="shimmer h-24 rounded-2xl border border-border/70 bg-card" />)}
              </div>
              <div className="shimmer h-64 rounded-2xl border border-border/70 bg-card" />
            </div>
          )}
          {!eod.isLoading && doc && (
            <div className="space-y-4">
              <StaffEodView document={doc} />
              <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">EOD Note</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">Add a note to this end-of-day report for record keeping.</p>
                  </div>
                  <Button size="sm" loading={saveNote.isPending} onClick={() => saveNote.mutate()}>Save note</Button>
                </div>
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} className="mt-3" placeholder="Write a note about this EOD report..." />
              </div>
            </div>
          )}
          {!eod.isLoading && !doc && <EmptyState title="No EOD report for this date" />}
        </>
      )}
    </StaffPageShell>
  )
}
