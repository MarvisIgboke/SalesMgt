import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  BadgeCheck,
  Bell,
  BriefcaseBusiness,
  Building2,
  Camera,
  ClipboardCheck,
  Eye,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Loader2,
  MessageSquare,
  Plus,
  Printer,
  Receipt,
  Search,
  Settings2,
  Shield,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { CardActions, type CardAction } from '@/components/common/card-actions'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { Pagination } from '@/components/common/pagination'
import { StatusBadge } from '@/components/common/status-badge'
import { ViewSwitch } from '@/components/common/view-switch'
import { StaffHubRibbonStats } from '@/features/staff/staff-hub-ribbon'
import { StaffDataPanel } from '@/features/staff/staff-data-panel'
import { StaffPerformanceCards, DepartmentPerformanceCards } from '@/features/staff/staff-performance-cards'
import { StaffDirectoryCard, DepartmentRecordCard, EngagementRecordCard } from '@/features/staff/staff-record-cards'
import { EngagementDocumentPicker, EngagementDocumentList } from '@/features/staff/engagement-document-picker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { BarChart, ChartCard, LineChart, PieChart, type ChartDatum } from '@/components/charts/charts'
import {
  staffApi,
  type StaffDocument,
  type StaffInput,
  type StaffMember,
} from '@/lib/api/endpoints/staff'
import { departmentsApi, type Department, type DepartmentInput } from '@/lib/api/endpoints/departments'
import { exportEngagementExcel, exportEngagementPdf, printEngagementReport, type ExportConfig } from '@/features/staff/engagement-export'
import { usePermissions } from '@/lib/use-permissions'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatDateTime } from '@/lib/utils'

const EMPTY_STAFF: StaffInput = {
  name: '', email: '', password: '', phone: '', sex: '', salary: 0, roles: [], department_id: null,
}
const EMPTY_DEPT: DepartmentInput = { name: '', code: '', description: '' }

const FIELD_CLASS = 'h-10 rounded-xl border-border/70 bg-surface-sunken/50 text-sm text-foreground shadow-sm transition-colors placeholder:text-muted-foreground/60 focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/20'
const TRIGGER_CLASS = 'h-10 rounded-xl border-border/70 bg-surface-sunken/50 text-sm shadow-sm focus:ring-2 focus:ring-primary/20'

function PremiumSection({ icon, title, hint }: { icon: ReactNode; title: string; hint?: string }) {
  return (
    <div className="flex items-center gap-2.5 border-b border-border/60 pb-2 pt-1">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-foreground">{title}</p>
        {hint && <p className="truncate text-[10px] text-muted-foreground">{hint}</p>}
      </div>
    </div>
  )
}

function PremiumField({ label, required, hint, className, children }: {
  label: string
  required?: boolean
  hint?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}{required && <span className="ml-0.5 text-primary">*</span>}
      </Label>
      {children}
      {hint && <p className="text-[10px] leading-4 text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** Send photo as multipart FormData; JSON.stringify(File) produces {} and fails Laravel's image rule. */
function buildStaffPayload(form: StaffInput): StaffInput | FormData {
  if (!form.image) {
    const { image: _image, ...rest } = form
    return rest
  }

  const data = new FormData()
  Object.entries(form).forEach(([key, value]) => {
    if (value === null || value === undefined || value === '' || key === 'image') return
    if (Array.isArray(value)) {
      value.forEach((item) => data.append(`${key}[]`, String(item)))
      return
    }
    data.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value))
  })
  data.append('image', form.image)
  return data
}

/** Currency-formatted salary field: stores a numeric value, displays comma-grouped digits. */
function SalaryInput({
  value,
  onChange,
}: {
  value: number
  onChange: (next: number) => void
}) {
  const [text, setText] = useState(() => (value > 0 ? new Intl.NumberFormat('en-NG').format(value) : ''))

  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-primary">₦</span>
      <Input
        inputMode="numeric"
        value={text}
        placeholder="e.g. 150,000"
        className={cn(FIELD_CLASS, 'pl-7 font-mono tabular-nums')}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, '').slice(0, 12)
          const next = digits ? Number(digits) : 0
          setText(digits ? new Intl.NumberFormat('en-NG').format(next) : '')
          onChange(next)
        }}
      />
    </div>
  )
}

type Drawer =
  | { kind: 'staff-edit'; staff: StaffMember }
  | { kind: 'staff-activity'; staff: StaffMember }
  | { kind: 'staff-department'; staff: StaffMember }
  | { kind: 'staff-documents'; staff: StaffMember }
  | { kind: 'dept-edit'; department: Department }
  | { kind: 'dept-staff'; department: Department }
  | { kind: 'dept-products'; department: Department }
  | { kind: 'dept-transactions'; department: Department }
  | null

export function StaffHubPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { can, canAny } = usePermissions()
  const currentUserId = useAuthStore((s) => s.session?.user.id)
  const isSuperAdmin = useAuthStore((s) => s.session?.user.roles.includes('Super Admin') ?? false)
  const branches = useAppStore((s) => s.branches)
  const activeBranchId = useAppStore((s) => s.context?.branch?.id ?? null)
  const switchBranch = useAppStore((s) => s.switchBranch)
  const [branchPending, setBranchPending] = useState(false)
  const canEdit = canAny('staff.edit', 'staff.create')
  const canManageDept = canAny('departments.manage')
  const canComplete = can('staff.edit')
  const canAssignTask = canAny('staff.edit', 'staff.view', 'store.manage')

  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState('')
  const [sex, setSex] = useState('')
  const [page, setPage] = useState(1)
  const [staffOpen, setStaffOpen] = useState(false)
  const [deptOpen, setDeptOpen] = useState(false)
  const [staffForm, setStaffForm] = useState<StaffInput>(EMPTY_STAFF)
  const [deptForm, setDeptForm] = useState<DepartmentInput>(EMPTY_DEPT)
  const [drawer, setDrawer] = useState<Drawer>(null)
  const [newDeptForStaff, setNewDeptForStaff] = useState('')
  const [engagementOpen, setEngagementOpen] = useState(false)
  const [engagementTab, setEngagementTab] = useState<'announcements' | 'queries' | 'tasks' | 'comments'>('announcements')
  const [taskDetailsId, setTaskDetailsId] = useState<number | null>(null)
  const [engagementDetail, setEngagementDetail] = useState<{
    id: string; kind: string; title: string; body: string; who: string; status: string; date: string; taskId: number | null; documents?: import('@/lib/api/endpoints/staff').EngagementDocument[]
  } | null>(null)
  const [announcement, setAnnouncement] = useState({ title: '', body: '', audience: 'all', branch_id: '', department_id: '' })
  const [queryForm, setQueryForm] = useState({ staff_id: '', title: '', message: '' })
  const [taskForm, setTaskForm] = useState({ staff_id: '', title: '', description: '', due_date: '' })
  const [commentForm, setCommentForm] = useState({ type: 'comment', title: '', body: '' })
  const [taskReport, setTaskReport] = useState('')
  const [taskFiles, setTaskFiles] = useState<File[]>([])
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({})
  const [documentTitle, setDocumentTitle] = useState('')
  const [documentFile, setDocumentFile] = useState<File | null>(null)
  const [previewDoc, setPreviewDoc] = useState<StaffDocument | null>(null)
  const [engagementDocs, setEngagementDocs] = useState<File[]>([])
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [staffPerfView, setStaffPerfView] = useState<'cards' | 'table'>('cards')
  const [deptPerfView, setDeptPerfView] = useState<'cards' | 'table'>('cards')
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [from, setFrom] = useState(() => localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [to, setTo] = useState(() => localDate(new Date()))
  const [params] = useSearchParams()
  const initialTab = params.get('tab')
  const [listTab, setListTab] = useState<'staff' | 'departments' | 'engagement' | 'tasks'>(
    initialTab === 'departments' || initialTab === 'engagement' || initialTab === 'tasks' ? initialTab : 'staff',
  )

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['staff-hub'] })
    void queryClient.invalidateQueries({ queryKey: ['staff'] })
  }
  const openTaskDetails = (id: number) => {
    setEngagementOpen(false)
    setTaskReport('')
    setTaskFiles([])
    setTaskDetailsId(id)
  }
  const closeTaskDetails = () => {
    setTaskDetailsId(null)
    setTaskReport('')
    setTaskFiles([])
  }

  const dashboard = useQuery({
    queryKey: ['staff-hub', 'dashboard', from, to],
    queryFn: () => staffApi.dashboard({ from, to }),
    placeholderData: (prev) => prev,
  })
  const rolesQuery = useQuery({
    queryKey: ['staff', 'roles'],
    queryFn: () => staffApi.roles(),
  })
  const staff = useQuery({
    queryKey: ['staff-hub', 'staff', page, search, role, departmentFilter, sex],
    queryFn: () => staffApi.list({
      page,
      per_page: 20,
      search: search || undefined,
      role: role || undefined,
      department_id: departmentFilter ? Number(departmentFilter) : undefined,
      sex: sex || undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const departments = useQuery({
    queryKey: ['staff-hub', 'departments'],
    queryFn: () => departmentsApi.list({ with_counts: true }),
  })
  const roles = useQuery({ queryKey: ['staff-hub', 'roles'], queryFn: () => staffApi.roles() })
  const engagementEnabled = engagementOpen || taskDetailsId !== null || listTab === 'engagement' || listTab === 'tasks'
  const announcements = useQuery({
    queryKey: ['staff-hub', 'announcements'],
    queryFn: () => staffApi.announcements(),
    enabled: engagementEnabled,
  })
  const queries = useQuery({
    queryKey: ['staff-hub', 'queries'],
    queryFn: () => staffApi.queries(),
    enabled: engagementEnabled,
  })
  const tasks = useQuery({
    queryKey: ['staff-hub', 'tasks'],
    queryFn: () => staffApi.tasks(),
    enabled: engagementEnabled,
  })
  const comments = useQuery({
    queryKey: ['staff-hub', 'comments'],
    queryFn: () => staffApi.comments(),
    enabled: engagementEnabled,
  })

  const drawerData = useQuery({
    queryKey: ['staff-hub', 'drawer', drawer?.kind, drawer && 'staff' in drawer ? drawer.staff.id : drawer && 'department' in drawer ? drawer.department.id : null],
    enabled: drawer !== null && !['staff-edit', 'staff-department', 'dept-edit'].includes(drawer?.kind ?? ''),
    queryFn: async () => {
      if (!drawer) return null
      if (drawer.kind === 'staff-documents') return staffApi.documents(drawer.staff.id)
      if (drawer.kind === 'dept-staff') return departments.data?.data?.find((d) => d.id === drawer.department.id)
      if (drawer.kind === 'dept-products') return departmentsApi.products(drawer.department.id)
      if (drawer.kind === 'dept-transactions') return departmentsApi.transactions(drawer.department.id)
      return null
    },
  })

  const onError = (error: unknown) => {
    if (error instanceof ApiError) {
      const details = error.errors
        ? Object.entries(error.errors)
            .flatMap(([field, messages]) => messages.map((message) => `${field}: ${message}`))
            .join(' • ')
        : error.message
      toast.error('Action failed', { description: details || error.message })
      return
    }
    toast.error('Action failed', { description: 'Unable to reach the server. Please try again.' })
  }

  const createStaff = useMutation({
    mutationFn: () => staffApi.create(buildStaffPayload(staffForm)),
    onSuccess: () => { toast.success('Staff member created'); setStaffOpen(false); setStaffForm(EMPTY_STAFF); reload() },
    onError,
  })
  const createDepartment = useMutation({
    mutationFn: () => departmentsApi.create(deptForm),
    onSuccess: () => { toast.success('Department created'); setDeptOpen(false); setDeptForm(EMPTY_DEPT); reload() },
    onError,
  })
  const toggleStaff = useMutation({
    mutationFn: (id: number) => staffApi.toggle(id),
    onSuccess: (response) => { toast.success(response.data.is_active ? 'Staff enabled' : 'Staff disabled'); reload() },
    onError,
  })
  const toggleDepartment = useMutation({
    mutationFn: (id: number) => departmentsApi.toggle(id),
    onSuccess: (response) => { toast.success(response.data.is_active ? 'Department enabled' : 'Department disabled'); reload() },
    onError,
  })
  const updateStaff = useMutation({
    mutationFn: () => staffApi.update(drawer && 'staff' in drawer ? drawer.staff.id : 0, buildStaffPayload(staffForm)),
    onSuccess: () => { toast.success('Staff updated'); setDrawer(null); reload() },
    onError,
  })
  const updateDepartment = useMutation({
    mutationFn: () => departmentsApi.update(drawer && 'department' in drawer ? drawer.department.id : 0, deptForm),
    onSuccess: () => { toast.success('Department updated'); setDrawer(null); reload() },
    onError,
  })
  const changeDepartment = useMutation({
    mutationFn: () => staffApi.changeDepartment(
      drawer && 'staff' in drawer ? drawer.staff.id : 0,
      newDeptForStaff ? Number(newDeptForStaff) : null,
    ),
    onSuccess: () => { toast.success('Staff department updated'); setDrawer(null); reload() },
    onError,
  })

  const uploadDocument = useMutation({
    mutationFn: () => staffApi.uploadDocument(
      drawer && 'staff' in drawer ? drawer.staff.id : 0,
      documentTitle,
      documentFile!,
    ),
    onSuccess: () => { toast.success('Document uploaded'); setDocumentTitle(''); setDocumentFile(null); queryClient.invalidateQueries({ queryKey: ['staff-hub', 'drawer'] }) },
    onError,
  })
  const removeDocument = useMutation({
    mutationFn: (id: number) => staffApi.removeDocument(id),
    onSuccess: () => { toast.success('Document removed'); queryClient.invalidateQueries({ queryKey: ['staff-hub', 'drawer'] }) },
    onError,
  })

  const createAnnouncement = useMutation({
    mutationFn: () => staffApi.createAnnouncement({
      title: announcement.title,
      body: announcement.body,
      audience: announcement.audience,
      branch_id: announcement.branch_id ? Number(announcement.branch_id) : undefined,
      department_id: announcement.department_id ? Number(announcement.department_id) : undefined,
      documents: engagementDocs,
    }),
    onSuccess: () => {
      toast.success('Announcement posted')
      setAnnouncement({ title: '', body: '', audience: 'all', branch_id: '', department_id: '' })
      setEngagementDocs([])
      reload()
    },
    onError,
  })
  const createQuery = useMutation({
    mutationFn: () => staffApi.createQuery({
      staff_id: Number(queryForm.staff_id), title: queryForm.title, message: queryForm.message,
      documents: engagementDocs,
    }),
    onSuccess: () => { toast.success('Query issued'); setQueryForm({ staff_id: '', title: '', message: '' }); setEngagementDocs([]); reload() },
    onError,
  })
  const createTask = useMutation({
    mutationFn: () => staffApi.createTask({
      staff_id: Number(taskForm.staff_id), title: taskForm.title,
      description: taskForm.description || undefined, due_date: taskForm.due_date || undefined,
      documents: engagementDocs,
    }),
    onSuccess: () => { toast.success('Task assigned'); setTaskForm({ staff_id: '', title: '', description: '', due_date: '' }); setEngagementDocs([]); reload() },
    onError,
  })
  const submitTask = useMutation({
    mutationFn: (id: number) => staffApi.submitTask(id, taskReport, taskFiles),
    onSuccess: () => { toast.success('Report and evidence submitted for admin review'); setTaskReport(''); setTaskFiles([]); reload() },
    onError,
  })
  const reviewTask = useMutation({
    mutationFn: ({ id, decision, notes }: { id: number; decision: 'completed' | 'returned' | 'cancelled'; notes?: string }) => staffApi.reviewTask(id, decision, notes),
    onSuccess: (res) => {
      const s = res.data.status
      toast.success(s === 'completed' ? 'Task marked completed' : s === 'cancelled' ? 'Task cancelled' : 'Task returned for revision')
      reload()
    },
    onError,
  })
  const createComment = useMutation({
    mutationFn: () => staffApi.createComment({
      type: commentForm.type, title: commentForm.title || undefined, body: commentForm.body,
      documents: engagementDocs,
    }),
    onSuccess: () => { toast.success('Comment submitted'); setCommentForm({ type: 'comment', title: '', body: '' }); setEngagementDocs([]); reload() },
    onError,
  })

  const data = dashboard.data?.data
  const staffRows = staff.data?.data ?? []
  const deptRows = departments.data?.data ?? []
  const taskRows = tasks.data?.data ?? []
  const mixData: ChartDatum[] = (data?.department_mix ?? []).map((item) => ({ label: item.label, value: item.value }))
  const salesData: ChartDatum[] = (data?.sales_by_staff ?? []).map((item) => ({ label: item.label, value: item.value }))
  const trendData: ChartDatum[] = (data?.sales_trend ?? []).map((item) => ({ label: item.month, value: item.value }))

  const engagementItems = [
    ...(announcements.data?.data ?? []).map((item) => ({
      id: `announcement-${item.id}`, kind: 'Announcement', title: item.title ?? 'Announcement',
      body: item.body ?? '', who: item.audience ?? '', status: '', date: item.created_at ?? '', documents: item.documents, taskId: null as number | null,
    })),
    ...(queries.data?.data ?? []).map((item) => ({
      id: `query-${item.id}`, kind: 'Query', title: item.title ?? 'Query',
      body: item.message ?? '', who: item.staff_name ?? '', status: item.status ?? 'open', date: item.created_at ?? '', documents: item.documents, taskId: null as number | null,
    })),
    ...(tasks.data?.data ?? []).map((item) => ({
      id: `task-${item.id}`, kind: 'Task', title: item.title ?? 'Task',
      body: [item.description, item.report ? `Report: ${item.report}` : null].filter(Boolean).join(' · '), who: item.staff_name ?? '', status: item.status ?? 'assigned', date: item.created_at ?? '', documents: item.documents, taskId: item.id as number | null,
    })),
    ...(comments.data?.data ?? []).map((item) => ({
      id: `comment-${item.id}`, kind: 'Comment', title: item.title ?? item.body ?? 'Comment',
      body: item.body ?? '', who: item.staff_name ?? '', status: item.response ?? '', date: item.created_at ?? '', documents: item.documents, taskId: null as number | null,
    })),
  ]

  const pageSize = 20
  const deptLastPage = Math.max(1, Math.ceil(deptRows.length / pageSize))
  const engagementLastPage = Math.max(1, Math.ceil(engagementItems.length / pageSize))
  const taskLastPage = Math.max(1, Math.ceil(taskRows.length / pageSize))
  const deptSafePage = Math.min(page, deptLastPage)
  const engagementSafePage = Math.min(page, engagementLastPage)
  const taskSafePage = Math.min(page, taskLastPage)
  const deptPagedRows = deptRows.slice((deptSafePage - 1) * pageSize, deptSafePage * pageSize)
  const engagementPagedRows = engagementItems.slice((engagementSafePage - 1) * pageSize, engagementSafePage * pageSize)
  const taskPagedRows = taskRows.slice((taskSafePage - 1) * pageSize, taskSafePage * pageSize)

  const exportTab = (() => {
    if (listTab === 'departments') {
      return {
        title: 'Departments',
        filename: 'staff-departments',
        sheetName: 'Departments',
        header: 'name,code,description,staff,products,status',
        rows: deptRows.map((d) => [d.name, d.code ?? '', d.description ?? '', String(d.staff_count ?? 0), String(d.products_count ?? 0), d.is_active ? 'active' : 'inactive']),
      }
    }
    if (listTab === 'engagement') {
      return {
        title: 'Staff Engagement',
        filename: 'staff-engagement',
        sheetName: 'Engagement',
        header: 'type,title,staff,body,status,date',
        rows: engagementItems.map((i) => [i.kind, i.title, i.who, i.body, i.status, i.date]),
      }
    }
    if (listTab === 'tasks') {
      return {
        title: 'Staff Tasks',
        filename: 'staff-tasks',
        sheetName: 'Tasks',
        header: 'title,staff,status,report,due,submitted',
        rows: taskRows.map((t) => [t.title ?? '', t.staff_name ?? '', t.status ?? '', t.report ?? '', t.due_date ?? '', t.submitted_at ?? '']),
      }
    }
    return {
      title: 'Staff Directory',
      filename: 'staff-directory',
      sheetName: 'Staff',
      header: 'name,email,phone,sex,roles,department,status',
      rows: staffRows.map((member) => [
        member.name, member.email, member.phone ?? '', member.sex ?? '',
        member.roles.join('|'), member.department ?? '', member.is_active ? 'active' : 'disabled',
      ]),
    }
  })()
  const exportRows: string[][] = exportTab.rows
  const exportConfig: ExportConfig<string[]> = {
    title: exportTab.title,
    filename: exportTab.filename,
    sheetName: exportTab.sheetName,
    filters: [],
    stats: [{ label: 'Total records', value: exportRows.length }],
    headers: exportTab.header.split(','),
    rowValues: (row) => row,
  }

  const drawerTitle = (() => {
    if (!drawer) return ''
    switch (drawer.kind) {
      case 'staff-edit': return `Edit ${drawer.staff.name}`
      case 'staff-activity': return `Activity · ${drawer.staff.name}`
      case 'staff-department': return `Department · ${drawer.staff.name}`
      case 'dept-edit': return `Edit ${drawer.department.name}`
      case 'dept-staff': return `Staff · ${drawer.department.name}`
      case 'dept-products': return `Products · ${drawer.department.name}`
      case 'dept-transactions': return `Transactions · ${drawer.department.name}`
    }
  })()

  const onBranchScopeChange = async (branchId: number | null) => {
    if (branchId === activeBranchId || branchPending) return
    setBranchPending(true)
    try {
      await switchBranch(branchId)
      queryClient.clear()
      // Full reload guarantees every statistic, chart, table and list on this
      // page recomputes against the newly selected branch.
      window.location.reload()
    } catch (error) {
      setBranchPending(false)
      toast.error(error instanceof ApiError ? error.message : 'Could not switch branch')
    }
  }

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader title="Staff & Departments" description="Workforce performance, directory and engagement.">
        <div className="flex flex-wrap items-center gap-2">
          {canManageDept && (
            <Button variant="outline" size="sm" onClick={() => { setDeptForm({ ...EMPTY_DEPT, branch_ids: activeBranchId ? [activeBranchId] : [] }); setDeptOpen(true) }}><Plus className="h-4 w-4" /> Department</Button>
          )}
          {canEdit && (
            <Button size="sm" onClick={() => {
              setStaffForm({
                ...EMPTY_STAFF,
                branch_ids: activeBranchId ? [activeBranchId] : [],
              })
              setStaffOpen(true)
            }}><Plus className="h-4 w-4" /> Add staff</Button>
          )}
        </div>
      </PageHeader>

      {/* Page-level branch scope: reloads all stats, charts, tables & lists */}
      <div className="relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-r from-surface-elevated via-card to-surface-elevated/60 px-4 py-3 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
        <div aria-hidden="true" className="pointer-events-none absolute -left-8 -top-8 h-20 w-20 rounded-full bg-primary/10 blur-2xl" />
        <div className="relative flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
            <Building2 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Branch scope</p>
            <p className="truncate text-xs font-semibold text-foreground">
              {branches.find((b) => b.id === activeBranchId)?.name ?? 'All branches'}
              <span className="ml-1.5 font-normal text-muted-foreground">· stats &amp; directory filtered</span>
            </p>
          </div>
        </div>

        <div className="relative flex flex-wrap items-center gap-1.5">
          {branchPending && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
          <button
            type="button"
            disabled={branchPending}
            onClick={() => void onBranchScopeChange(null)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-60',
              activeBranchId == null
                ? 'border-primary/50 bg-primary/15 text-primary'
                : 'border-border/70 bg-background/70 text-muted-foreground hover:text-foreground',
            )}
          >
            All branches
          </button>
          {branches.filter((b) => b.is_active).map((branch) => (
            <button
              key={branch.id}
              type="button"
              disabled={branchPending}
              onClick={() => void onBranchScopeChange(branch.id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-60',
                activeBranchId === branch.id
                  ? 'border-primary/50 bg-primary/15 text-primary'
                  : 'border-border/70 bg-background/70 text-muted-foreground hover:text-foreground',
              )}
            >
              {activeBranchId === branch.id && <BadgeCheck className="h-3.5 w-3.5" />}
              {branch.name}
            </button>
          ))}
        </div>
      </div>

      {dashboard.isLoading && <LoadingState rows={5} />}
      {dashboard.isError && <ErrorState error={dashboard.error} onRetry={() => dashboard.refetch()} />}
      {data && (
        <>
          <StaffHubRibbonStats
            loading={dashboard.isLoading}
            data={{
              total_staff: data.stats.total_staff,
              total_departments: data.stats.total_departments,
              on_duty: data.stats.on_duty,
              active_shift_sales: data.active_shift_sales ?? 0,
              currency: 'NGN',
            }}
          />

          <div className="grid gap-3 lg:grid-cols-3">
            <ChartCard title="Staff by department" subtitle="Headcount share"><PieChart data={mixData} /></ChartCard>
            <ChartCard title="Sales by staff" subtitle="This month"><BarChart data={salesData} formatValue={formatCurrency} /></ChartCard>
            <ChartCard title="Sales trend" subtitle="Last 6 months"><LineChart points={trendData} formatValue={formatCurrency} labelFormatter={(label) => label} /></ChartCard>
          </div>

          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border/70 bg-surface-elevated px-4 py-3">
            <div className="grid gap-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Performance from</Label>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40 text-xs" />
            </div>
            <div className="grid gap-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">To</Label>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40 text-xs" />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const now = new Date()
                setFrom(localDate(new Date(now.getFullYear(), now.getMonth(), 1)))
                setTo(localDate(now))
              }}
            >
              This month
            </Button>
            <Button variant="ghost" size="sm" onClick={() => { setFrom('2020-01-01'); setTo(localDate(new Date())) }}>
              All time
            </Button>
            {dashboard.isFetching && <span className="ml-auto font-mono text-[10px] text-muted-foreground">Updating…</span>}
          </div>

          <Tabs defaultValue="staff-performance">
            <TabsList>
              <TabsTrigger value="staff-performance">Staff performance</TabsTrigger>
              <TabsTrigger value="department-performance">Department performance</TabsTrigger>
            </TabsList>
            <TabsContent value="staff-performance">
              <StaffPerformanceCards
                title="Staff performance"
                subtitle="Top performers by sales, orders and shifts"
                rows={data.performance.slice(0, 10)}
                viewMode={staffPerfView}
                onViewModeChange={setStaffPerfView}
                onOpenStaff={(id) => navigate(`/staff/${id}`)}
              />
            </TabsContent>
            <TabsContent value="department-performance">
              <DepartmentPerformanceCards
                title="Department performance"
                subtitle="Staff, items sold and sales by department"
                rows={data.department_performance}
                viewMode={deptPerfView}
                onViewModeChange={setDeptPerfView}
              />
            </TabsContent>
          </Tabs>
        </>
      )}

      {/* Shared toolbar for Staff list, Departments and Engagement sections */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-surface-elevated px-4 py-2.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          {listTab === 'departments' ? `${deptRows.length} departments` : listTab === 'engagement' ? `${engagementItems.length} engagement records` : listTab === 'tasks' ? `${taskRows.length} tasks` : `${staffRows.length} staff`}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <ViewSwitch value={viewMode} onChange={setViewMode} />
          <CardActions iconOnly actions={[
            { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => printEngagementReport(exportRows, exportConfig) },
            { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => exportEngagementPdf(exportRows, exportConfig) },
            { label: 'Excel', icon: <FileSpreadsheet className="h-3.5 w-3.5" />, onClick: () => void exportEngagementExcel(exportRows, exportConfig) },
          ]} />
        </div>
      </div>

      <Tabs value={listTab} onValueChange={(value) => { setListTab(value as typeof listTab); setPage(1) }}>
        <TabsList>
          <TabsTrigger value="staff">Staff list</TabsTrigger>
          <TabsTrigger value="departments">Departments</TabsTrigger>
          <TabsTrigger value="engagement">Engagement</TabsTrigger>
          <TabsTrigger value="tasks"><ClipboardCheck className="h-3.5 w-3.5" /> Tasks</TabsTrigger>
        </TabsList>

        <TabsContent value="staff" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-52">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => { setPage(1); setSearch(event.target.value) }} placeholder="Search by name" className="pl-9" />
            </div>
            <Select value={role || 'all'} onValueChange={(value) => { setPage(1); setRole(value === 'all' ? '' : value) }}>
              <SelectTrigger className="h-9 w-44"><SelectValue placeholder="Role" /></SelectTrigger>
              <SelectContent><SelectItem value="all">All roles</SelectItem>{(roles.data?.data ?? []).map((item) => <SelectItem key={item.name} value={item.name}>{item.name}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={departmentFilter || 'all'} onValueChange={(value) => { setPage(1); setDepartmentFilter(value === 'all' ? '' : value) }}>
              <SelectTrigger className="h-9 w-44"><SelectValue placeholder="Department" /></SelectTrigger>
              <SelectContent><SelectItem value="all">All departments</SelectItem>{deptRows.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={sex || 'all'} onValueChange={(value) => { setPage(1); setSex(value === 'all' ? '' : value) }}>
              <SelectTrigger className="h-9 w-28"><SelectValue placeholder="Sex" /></SelectTrigger>
              <SelectContent><SelectItem value="all">All</SelectItem><SelectItem value="male">Male</SelectItem><SelectItem value="female">Female</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
            </Select>
          </div>

          {staff.isLoading && <LoadingState rows={4} />}
          {staff.isError && <ErrorState error={staff.error} onRetry={() => staff.refetch()} />}
          {!staff.isLoading && staffRows.length === 0 && (
            <EmptyState title="No staff found" description="Adjust filters or add a staff member." icon={<Users className="h-6 w-6" />} />
          )}
          {viewMode === 'table' ? (
            <div className="staff-print overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
              <Table>
                <TableHeader>
                  <TableRow className="bg-surface-sunken/70">
                    <TableHead>Staff</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {staffRows.map((member) => (
                    <TableRow key={member.id} className="hover:bg-surface-sunken/40">
                      <TableCell>
                        <button type="button" onClick={() => navigate(`/staff/${member.id}`)} className="text-left font-semibold text-primary hover:underline">
                          {member.name}
                        </button>
                        <p className="font-mono text-[10px] text-muted-foreground">{member.email}</p>
                      </TableCell>
                      <TableCell>{member.roles.join(', ') || '—'}</TableCell>
                      <TableCell>{member.department ?? '—'}</TableCell>
                      <TableCell className="font-mono text-xs">{member.phone ?? '—'}</TableCell>
                      <TableCell><StatusBadge status={member.is_active ? 'active' : 'inactive'} /></TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => navigate(`/staff/${member.id}`)}>Details</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
          <div className="staff-print grid gap-3 grid-cols-1 md:grid-cols-2">
            {staffRows.map((member) => (
              <StaffDirectoryCard
                key={member.id}
                member={member}
                onOpen={() => navigate(`/staff/${member.id}`)}
                actions={[
                    {
                      label: 'Sales / Shifts', icon: <Receipt className="h-3.5 w-3.5" />,
                      onClick: () => setDrawer({ kind: 'staff-activity', staff: member }),
                    },
                    {
                      label: 'Profile', icon: <Settings2 className="h-3.5 w-3.5" />,
                      onClick: () => {
                        setStaffForm({
                          name: member.name, email: member.email, password: '', phone: member.phone ?? '',
                          sex: member.sex ?? '', nin: member.nin ?? '', dob: member.dob ?? '', address: member.address ?? '',
                          marital_status: member.marital_status ?? '', guarantor_name: member.guarantor_name ?? '',
                          guarantor_phone: member.guarantor_phone ?? '', guarantor_address: member.guarantor_address ?? '',
                          salary: member.salary, roles: member.roles, department_id: member.department_id ?? null,
                        })
                        setDrawer({ kind: 'staff-edit', staff: member })
                      },
                    },
                    {
                      label: 'Documents', icon: <FileText className="h-3.5 w-3.5" />,
                      onClick: () => setDrawer({ kind: 'staff-documents', staff: member }),
                    },
                    { label: 'Details', icon: <Eye className="h-3.5 w-3.5" />, onClick: () => navigate(`/staff/${member.id}`) },
                    { label: 'Attendance', icon: <ClipboardCheck className="h-3.5 w-3.5" />, onClick: () => navigate(`/staff/${member.id}`) },
                    { label: 'Payroll', icon: <Wallet className="h-3.5 w-3.5" />, onClick: () => navigate(`/staff/${member.id}`) },
                    { label: 'EOD', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => navigate(`/staff/${member.id}`) },
                    { label: 'Queries', icon: <MessageSquare className="h-3.5 w-3.5" />, onClick: () => setEngagementOpen(true) },
                    {
                      label: 'Department', icon: <Building2 className="h-3.5 w-3.5" />,
                      onClick: () => setDrawer({ kind: 'staff-department', staff: member }),
                    },
                    ...(canEdit ? [{
                      label: member.is_active ? 'Disable' : 'Enable',
                      loading: toggleStaff.isPending,
                      onClick: () => toggleStaff.mutate(member.id),
                    }] : []),
                  ] satisfies CardAction[]}
              />
            ))}
          </div>
          )}
          <Pagination page={page} lastPage={staff.data?.meta?.last_page ?? 1} total={staff.data?.meta?.total} totalLabel="staff" isFetching={staff.isFetching} onPageChange={setPage} />
        </TabsContent>

        <TabsContent value="departments" className="space-y-3">
          <div className="staff-print">
          <StaffDataPanel
            title="Departments"
            subtitle={`${deptRows.length} departments · staff and product counts`}
            rows={deptPagedRows}
            columns={[
              { key: 'name', label: 'Department', render: (d) => <span className="font-semibold">{d.name}</span> },
              { key: 'code', label: 'Code', render: (d) => d.code || '—' },
              { key: 'staff', label: 'Staff', align: 'right', render: (d) => <span className="font-mono">{d.staff_count ?? 0}</span> },
              { key: 'products', label: 'Products', align: 'right', render: (d) => <span className="font-mono">{d.products_count ?? 0}</span> },
              { key: 'status', label: 'Status', render: (d) => <StatusBadge status={d.is_active ? 'active' : 'inactive'} /> },
              { key: 'actions', label: 'Actions', align: 'right', render: (d) => (
                <div className="flex justify-end"><CardActions iconOnly actions={[
                  { label: 'Details', icon: <Settings2 className="h-3.5 w-3.5" />, onClick: () => {
                    setDeptForm({ name: d.name, code: d.code ?? '', description: d.description ?? '', branch_ids: d.branch_ids ?? [] })
                    setDrawer({ kind: 'dept-edit', department: d })
                  } },
                  { label: 'Staff', icon: <Users className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'dept-staff', department: d }) },
                  { label: 'Products', icon: <PackageIcon />, onClick: () => setDrawer({ kind: 'dept-products', department: d }) },
                  { label: 'Transactions', icon: <Receipt className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'dept-transactions', department: d }) },
                ] satisfies CardAction[]} /></div>
              ) },
            ]}
            icon={Building2}
            renderCard={(d) => (
              <DepartmentRecordCard
                department={d}
                onViewStaff={() => setDrawer({ kind: 'dept-staff', department: d })}
                actions={[
                  { label: 'Details', icon: <Settings2 className="h-3.5 w-3.5" />, onClick: () => {
                    setDeptForm({ name: d.name, code: d.code ?? '', description: d.description ?? '', branch_ids: d.branch_ids ?? [] })
                    setDrawer({ kind: 'dept-edit', department: d })
                  } },
                  { label: 'Staff', icon: <Users className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'dept-staff', department: d }) },
                  { label: 'Products', icon: <PackageIcon />, onClick: () => setDrawer({ kind: 'dept-products', department: d }) },
                  { label: 'Transactions', icon: <Receipt className="h-3.5 w-3.5" />, onClick: () => setDrawer({ kind: 'dept-transactions', department: d }) },
                  ...(canManageDept ? [{
                    label: d.is_active ? 'Disable' : 'Enable',
                    loading: toggleDepartment.isPending,
                    onClick: () => toggleDepartment.mutate(d.id),
                  }] : []),
                ] satisfies CardAction[]}
              />
            )}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={departments.isLoading}
            headerExtra={canManageDept ? (
              <Button size="sm" onClick={() => { setDeptForm({ ...EMPTY_DEPT, branch_ids: activeBranchId ? [activeBranchId] : [] }); setDeptOpen(true) }}><Plus className="h-4 w-4" /> New department</Button>
            ) : undefined}
          />
          <Pagination page={deptSafePage} lastPage={deptLastPage} total={deptRows.length} totalLabel="departments" onPageChange={setPage} />
          </div>
        </TabsContent>

        <TabsContent value="engagement" className="space-y-3">
          <div className="staff-print">
          <StaffDataPanel
            title="Engagement"
            subtitle="Announcements, queries, tasks and staff feedback"
            rows={engagementPagedRows}
            columns={[
              { key: 'kind', label: 'Type', render: (i) => <Badge variant="outline">{i.kind}</Badge> },
              { key: 'title', label: 'Title', render: (i) => (
                <button type="button" onClick={() => setEngagementDetail(i)} className="text-left font-semibold text-primary hover:underline">
                  {i.title}
                </button>
              ) },
              { key: 'who', label: 'Staff / Audience', render: (i) => i.who || '—' },
              { key: 'body', label: 'Details', render: (i) => (
                <span className="block w-56 truncate text-xs text-muted-foreground" title={i.body || ''}>{i.body || '—'}</span>
              ) },
              { key: 'status', label: 'Status', render: (i) => i.status ? <StatusBadge status={i.status} /> : '—' },
              { key: 'date', label: 'Date', render: (i) => i.date ? formatDateTime(i.date) : '—' },
            ]}
            icon={MessageSquare}
            renderCard={(item) => (
              <EngagementRecordCard item={item} onOpenTask={openTaskDetails} onOpen={setEngagementDetail} />
            )}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={announcements.isLoading || queries.isLoading || tasks.isLoading || comments.isLoading}
            emptyTitle="No engagement records"
            emptyDescription="Create an announcement, query, task or comment to see it here."
            headerExtra={<Button size="sm" onClick={() => setEngagementOpen(true)}><Plus className="h-4 w-4" /> New</Button>}
          />
          <Pagination page={engagementSafePage} lastPage={engagementLastPage} total={engagementItems.length} totalLabel="engagement" onPageChange={setPage} />
          </div>
        </TabsContent>

        <TabsContent value="tasks" className="space-y-3">
          <div className="staff-print">
            <StaffDataPanel
              title="Staff Tasks"
              subtitle="Select a task to view its report, evidence and review status"
              rows={taskPagedRows}
              columns={[
                { key: 'title', label: 'Task', render: (t) => (
                  <button type="button" onClick={() => openTaskDetails(t.id)} className="text-left font-semibold text-primary hover:underline">
                    {t.title ?? 'Task'}
                  </button>
                ) },
                { key: 'staff', label: 'Staff', render: (t) => t.staff_name ?? '—' },
                { key: 'due', label: 'Due', render: (t) => t.due_date ? formatDate(t.due_date) : '—' },
                { key: 'status', label: 'Status', render: (t) => <StatusBadge status={t.status ?? 'assigned'} /> },
                { key: 'report', label: 'Report', render: (t) => (
                  <span className="block w-56 truncate text-xs text-muted-foreground" title={t.report ?? ''}>{t.report ?? '—'}</span>
                ) },
                { key: 'documents', label: 'Evidence', render: (t) => t.documents?.length ? `${t.documents.length} file${t.documents.length > 1 ? 's' : ''}` : '—' },
              ]}
              icon={ClipboardCheck}
              cardTitle={(t) => (
                <button type="button" onClick={() => openTaskDetails(t.id)} className="text-left font-semibold text-primary hover:underline">
                  {t.title ?? 'Task'}
                </button>
              )}
              cardSubtitle={(t) => `${t.staff_name ?? 'Unassigned'}${t.due_date ? ` · due ${formatDate(t.due_date)}` : ''}`}
              cardMeta={(t) => <StatusBadge status={t.status ?? 'assigned'} />}
              cardFields={(t) => [
                { label: 'Description', value: t.description ?? '—', span: 2 },
                { label: 'Submitted report', value: t.report ?? '—', span: 2 },
                ...(t.documents?.length ? [{ label: 'Documents & evidence', value: <EngagementDocumentList documents={t.documents} />, span: 2 as const }] : []),
                ...(t.review_notes ? [{ label: 'Review note', value: t.review_notes, span: 2 as const }] : []),
              ]}
              viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
              loading={tasks.isLoading}
              emptyTitle="No tasks assigned"
              emptyDescription="Assign a task to see it here."
              headerExtra={canAssignTask ? (
                <Button size="sm" onClick={() => { setEngagementTab('tasks'); setEngagementOpen(true) }}>
                  <Plus className="h-4 w-4" /> Assign task
                </Button>
              ) : undefined}
            />
            <Pagination page={taskSafePage} lastPage={taskLastPage} total={taskRows.length} totalLabel="tasks" onPageChange={setPage} />
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={staffOpen} onOpenChange={setStaffOpen}>
        <DialogContent className="flex max-h-[92vh] max-w-4xl flex-col gap-0 overflow-hidden rounded-3xl border border-border/70 bg-card p-0 shadow-[0_36px_90px_-48px_rgba(0,0,0,0.85)]">
          {/* Premium header */}
          <div className="relative shrink-0 border-b border-border/70 bg-gradient-to-r from-primary/[0.10] via-surface-elevated to-background px-6 py-5 pr-12">
            <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full bg-primary/10 blur-3xl" />
            <div className="relative flex items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary shadow-sm">
                <UserRound className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-primary">Staff directory · new record</p>
                <DialogTitle className="mt-0.5 text-lg font-black tracking-tight text-foreground">Add staff member</DialogTitle>
                <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
                  Create a profile with employment, identity, guarantor and access details.
                </DialogDescription>
              </div>
            </div>
          </div>

          {/* Scrollable body */}
          <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto overscroll-contain p-6 md:grid-cols-[232px_1fr] [scrollbar-width:thin] [scrollbar-color:hsl(var(--border))_transparent]">
            {/* Identity rail */}
            <div className="space-y-3">
              <ProfilePhotoField
                file={staffForm.image}
                name={staffForm.name}
                onChange={(file) => setStaffForm({ ...staffForm, image: file })}
              />
              <div className="rounded-2xl border border-border/70 bg-surface-sunken/40 p-3.5">
                <p className="flex items-center gap-1.5 font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-primary">
                  <Sparkles className="h-3 w-3" /> Onboarding preview
                </p>
                <div className="mt-2.5 space-y-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Email</span><span className="truncate font-medium text-foreground">{staffForm.email || '—'}</span></div>
                  <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Salary</span><span className="font-mono font-semibold text-foreground">₦{new Intl.NumberFormat('en-NG').format(staffForm.salary)}</span></div>
                  <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Roles</span><span className="font-semibold text-foreground">{staffForm.roles?.length ?? 0}</span></div>
                </div>
              </div>
              <div className="rounded-2xl border border-info/25 bg-info/[0.06] p-3.5 text-[10px] leading-relaxed text-muted-foreground">
                <p className="mb-1 flex items-center gap-1.5 font-semibold text-info"><ShieldCheck className="h-3.5 w-3.5" /> Next steps</p>
                Attach a verified bank account on the staff profile to include them in the monthly bank payment instruction.
              </div>
            </div>

            {/* Form sections */}
            <div className="space-y-5">
              <div className="space-y-3">
                <PremiumSection icon={<KeyRound className="h-3.5 w-3.5" />} title="Account" hint="Login credentials & contact" />
                <div className="grid gap-3 sm:grid-cols-2">
                  <PremiumField label="Full name" required>
                    <Input className={FIELD_CLASS} value={staffForm.name} onChange={(event) => setStaffForm({ ...staffForm, name: event.target.value })} placeholder="e.g. Ada Okafor" />
                  </PremiumField>
                  <PremiumField label="Phone">
                    <Input className={FIELD_CLASS} value={staffForm.phone ?? ''} onChange={(event) => setStaffForm({ ...staffForm, phone: event.target.value })} placeholder="e.g. 080 1234 5678" />
                  </PremiumField>
                  <PremiumField label="Email address" required>
                    <Input className={FIELD_CLASS} type="email" value={staffForm.email} onChange={(event) => setStaffForm({ ...staffForm, email: event.target.value })} placeholder="name@company.com" />
                  </PremiumField>
                  <PremiumField label="Password" hint="Leave blank to auto-generate a secure password.">
                    <Input className={FIELD_CLASS} type="password" value={staffForm.password ?? ''} onChange={(event) => setStaffForm({ ...staffForm, password: event.target.value })} placeholder="Minimum 8 characters" />
                    {(staffForm.password ?? '').length > 0 && (staffForm.password ?? '').length < 8 && (
                      <p className="text-[11px] font-medium text-destructive">Password must be at least 8 characters.</p>
                    )}
                  </PremiumField>
                </div>
              </div>

              <div className="space-y-3">
                <PremiumSection icon={<BriefcaseBusiness className="h-3.5 w-3.5" />} title="Employment" hint="Role placement & monthly compensation" />
                <div className="grid gap-3 sm:grid-cols-2">
                  <PremiumField label="Department">
                    <Select value={staffForm.department_id ? String(staffForm.department_id) : 'none'} onValueChange={(value) => setStaffForm({ ...staffForm, department_id: value === 'none' ? null : Number(value) })}>
                      <SelectTrigger className={TRIGGER_CLASS}><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="none">Unassigned</SelectItem>{deptRows.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </PremiumField>
                  <PremiumField label="Monthly salary">
                    <SalaryInput
                      key={staffOpen ? 'create-salary' : 'create-closed'}
                      value={staffForm.salary}
                      onChange={(salary) => setStaffForm((prev) => ({ ...prev, salary }))}
                    />
                  </PremiumField>
                  <PremiumField label="Assigned branches" className="sm:col-span-2" hint="Determines which branch data this staff member can access.">
                    <BranchPicker
                      branches={branches}
                      selected={staffForm.branch_ids ?? []}
                      onChange={(branch_ids) => setStaffForm((prev) => ({ ...prev, branch_ids }))}
                    />
                  </PremiumField>
                  <PremiumField label="Sex">
                    <Select value={staffForm.sex || 'none'} onValueChange={(value) => setStaffForm({ ...staffForm, sex: value === 'none' ? undefined : value })}>
                      <SelectTrigger className={TRIGGER_CLASS}><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="none">Not set</SelectItem><SelectItem value="male">Male</SelectItem><SelectItem value="female">Female</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
                    </Select>
                  </PremiumField>
                  <PremiumField label="Marital status">
                    <Select value={staffForm.marital_status || 'none'} onValueChange={(value) => setStaffForm({ ...staffForm, marital_status: value === 'none' ? undefined : value })}>
                      <SelectTrigger className={TRIGGER_CLASS}><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="none">Not set</SelectItem><SelectItem value="single">Single</SelectItem><SelectItem value="married">Married</SelectItem><SelectItem value="divorced">Divorced</SelectItem><SelectItem value="widowed">Widowed</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
                    </Select>
                  </PremiumField>
                </div>
              </div>

              <div className="space-y-3">
                <PremiumSection icon={<BadgeCheck className="h-3.5 w-3.5" />} title="Identity" hint="Optional verification details" />
                <div className="grid gap-3 sm:grid-cols-2">
                  <PremiumField label="NIN / ID number">
                    <Input className={FIELD_CLASS} value={staffForm.nin ?? ''} onChange={(event) => setStaffForm({ ...staffForm, nin: event.target.value })} placeholder="Optional" />
                  </PremiumField>
                  <PremiumField label="Date of birth">
                    <Input className={FIELD_CLASS} type="date" value={staffForm.dob ?? ''} onChange={(event) => setStaffForm({ ...staffForm, dob: event.target.value })} />
                  </PremiumField>
                </div>
                <PremiumField label="Residential address">
                  <Input className={FIELD_CLASS} value={staffForm.address ?? ''} onChange={(event) => setStaffForm({ ...staffForm, address: event.target.value })} placeholder="Street, city, state" />
                </PremiumField>
              </div>

              <div className="space-y-3">
                <PremiumSection icon={<Shield className="h-3.5 w-3.5" />} title="Guarantor" hint="Emergency / guarantor contact" />
                <div className="grid gap-3 sm:grid-cols-2">
                  <PremiumField label="Guarantor name">
                    <Input className={FIELD_CLASS} value={staffForm.guarantor_name ?? ''} onChange={(event) => setStaffForm({ ...staffForm, guarantor_name: event.target.value })} placeholder="Full name" />
                  </PremiumField>
                  <PremiumField label="Guarantor phone">
                    <Input className={FIELD_CLASS} value={staffForm.guarantor_phone ?? ''} onChange={(event) => setStaffForm({ ...staffForm, guarantor_phone: event.target.value })} placeholder="Phone number" />
                  </PremiumField>
                </div>
                <PremiumField label="Guarantor address">
                  <Input className={FIELD_CLASS} value={staffForm.guarantor_address ?? ''} onChange={(event) => setStaffForm({ ...staffForm, guarantor_address: event.target.value })} placeholder="Street, city, state" />
                </PremiumField>
              </div>

              <div className="space-y-3">
                <PremiumSection icon={<Users className="h-3.5 w-3.5" />} title="Access & roles" hint="Select one or more roles for this staff member" />
                <RolePicker
                  roles={rolesQuery.data?.data ?? []}
                  selected={staffForm.roles ?? []}
                  allowSuperAdmin={isSuperAdmin}
                  onChange={(roles) => setStaffForm((prev) => ({ ...prev, roles }))}
                />
                {(staffForm.roles ?? []).includes('Sales Representative') && !staffForm.department_id && (
                  <p className="text-[11px] font-medium text-destructive">Sales Representatives must be assigned to a department above.</p>
                )}
              </div>
            </div>
          </div>

          {/* Sticky footer */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-surface-elevated/60 px-6 py-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Fields marked <span className="text-primary">*</span> are required
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" className="rounded-xl" onClick={() => setStaffOpen(false)}>Cancel</Button>
              <Button
                className="rounded-xl px-5 shadow-[0_10px_24px_-12px_rgba(139,92,246,0.8)]"
                loading={createStaff.isPending}
                disabled={
                  !staffForm.name.trim()
                  || !staffForm.email.trim()
                  || ((staffForm.password ?? '').length > 0 && (staffForm.password ?? '').length < 8)
                  || ((staffForm.roles ?? []).includes('Sales Representative') && !staffForm.department_id)
                }
                onClick={() => createStaff.mutate()}
              >
                <Plus className="h-4 w-4" /> Create staff member
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {drawer?.kind === 'staff-edit' && (
        <Dialog open onOpenChange={(open) => !open && setDrawer(null)}>
          <DialogContent className="flex max-h-[92vh] max-w-4xl flex-col gap-0 overflow-hidden rounded-3xl border border-border/70 bg-card p-0 shadow-[0_36px_90px_-48px_rgba(0,0,0,0.85)]">
            <div className="relative shrink-0 border-b border-border/70 bg-gradient-to-r from-primary/[0.10] via-surface-elevated to-background px-6 py-5 pr-12">
              <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full bg-primary/10 blur-3xl" />
              <div className="relative flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary shadow-sm">
                  <UserRound className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-primary">Staff directory · edit record</p>
                  <DialogTitle className="mt-0.5 text-lg font-black tracking-tight text-foreground">{drawer.staff.name}</DialogTitle>
                  <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
                    Update employment, identity, guarantor, branch and access details.
                  </DialogDescription>
                </div>
              </div>
            </div>

            <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto overscroll-contain p-6 md:grid-cols-[232px_1fr] [scrollbar-width:thin] [scrollbar-color:hsl(var(--border))_transparent]">
              <div className="space-y-3">
                <ProfilePhotoField
                  file={staffForm.image}
                  existingUrl={drawer.staff.avatar_url}
                  name={staffForm.name}
                  onChange={(file) => setStaffForm({ ...staffForm, image: file })}
                />
                <div className="rounded-2xl border border-border/70 bg-surface-sunken/40 p-3.5">
                  <p className="flex items-center gap-1.5 font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-primary">
                    <Sparkles className="h-3 w-3" /> Profile snapshot
                  </p>
                  <div className="mt-2.5 space-y-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Email</span><span className="truncate font-medium text-foreground">{staffForm.email || '—'}</span></div>
                    <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Salary</span><span className="font-mono font-semibold text-foreground">₦{new Intl.NumberFormat('en-NG').format(staffForm.salary)}</span></div>
                    <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Branches</span><span className="font-semibold text-foreground">{staffForm.branch_ids?.length ?? 0}</span></div>
                    <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Roles</span><span className="font-semibold text-foreground">{staffForm.roles?.length ?? 0}</span></div>
                  </div>
                </div>
                <div className="rounded-2xl border border-info/25 bg-info/[0.06] p-3.5 text-[10px] leading-relaxed text-muted-foreground">
                  <p className="mb-1 flex items-center gap-1.5 font-semibold text-info"><ShieldCheck className="h-3.5 w-3.5" /> Payroll note</p>
                  Attach a finance-verified bank account on the staff profile to include them in the bank payment instruction.
                </div>
              </div>

              <div className="space-y-5">
                <div className="space-y-3">
                  <PremiumSection icon={<KeyRound className="h-3.5 w-3.5" />} title="Account" hint="Login credentials & contact" />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <PremiumField label="Full name" required>
                      <Input className={FIELD_CLASS} value={staffForm.name} onChange={(event) => setStaffForm({ ...staffForm, name: event.target.value })} placeholder="e.g. Ada Okafor" />
                    </PremiumField>
                    <PremiumField label="Phone">
                      <Input className={FIELD_CLASS} value={staffForm.phone ?? ''} onChange={(event) => setStaffForm({ ...staffForm, phone: event.target.value })} placeholder="e.g. 080 1234 5678" />
                    </PremiumField>
                    <PremiumField label="Email address" required className="sm:col-span-2">
                      <Input className={FIELD_CLASS} type="email" value={staffForm.email} onChange={(event) => setStaffForm({ ...staffForm, email: event.target.value })} placeholder="name@company.com" />
                    </PremiumField>
                    <PremiumField label="New password" hint="Leave blank to keep the current password.">
                      <Input className={FIELD_CLASS} type="password" value={staffForm.password ?? ''} onChange={(event) => setStaffForm({ ...staffForm, password: event.target.value })} placeholder="Minimum 8 characters" />
                      {(staffForm.password ?? '').length > 0 && (staffForm.password ?? '').length < 8 && (
                        <p className="text-[11px] font-medium text-destructive">Password must be at least 8 characters.</p>
                      )}
                    </PremiumField>
                  </div>
                </div>

                <div className="space-y-3">
                  <PremiumSection icon={<BriefcaseBusiness className="h-3.5 w-3.5" />} title="Employment" hint="Department, placement & monthly compensation" />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <PremiumField label="Department">
                      <Select value={staffForm.department_id ? String(staffForm.department_id) : 'none'} onValueChange={(value) => setStaffForm({ ...staffForm, department_id: value === 'none' ? null : Number(value) })}>
                        <SelectTrigger className={TRIGGER_CLASS}><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="none">Unassigned</SelectItem>{deptRows.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent>
                      </Select>
                    </PremiumField>
                    <PremiumField label="Monthly salary">
                      <SalaryInput
                        key={`edit-salary-${drawer.staff.id}`}
                        value={staffForm.salary}
                        onChange={(salary) => setStaffForm((prev) => ({ ...prev, salary }))}
                      />
                    </PremiumField>
                    <PremiumField label="Sex">
                      <Select value={staffForm.sex || 'none'} onValueChange={(value) => setStaffForm({ ...staffForm, sex: value === 'none' ? undefined : value })}>
                        <SelectTrigger className={TRIGGER_CLASS}><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="none">Not set</SelectItem><SelectItem value="male">Male</SelectItem><SelectItem value="female">Female</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
                      </Select>
                    </PremiumField>
                    <PremiumField label="Marital status">
                      <Select value={staffForm.marital_status || 'none'} onValueChange={(value) => setStaffForm({ ...staffForm, marital_status: value === 'none' ? undefined : value })}>
                        <SelectTrigger className={TRIGGER_CLASS}><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="none">Not set</SelectItem><SelectItem value="single">Single</SelectItem><SelectItem value="married">Married</SelectItem><SelectItem value="divorced">Divorced</SelectItem><SelectItem value="widowed">Widowed</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
                      </Select>
                    </PremiumField>
                  </div>
                </div>

                <div className="space-y-3">
                  <PremiumSection icon={<BadgeCheck className="h-3.5 w-3.5" />} title="Identity" hint="Optional verification details" />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <PremiumField label="NIN / ID number">
                      <Input className={FIELD_CLASS} value={staffForm.nin ?? ''} onChange={(event) => setStaffForm({ ...staffForm, nin: event.target.value })} placeholder="Optional" />
                    </PremiumField>
                    <PremiumField label="Date of birth">
                      <Input className={FIELD_CLASS} type="date" value={staffForm.dob ?? ''} onChange={(event) => setStaffForm({ ...staffForm, dob: event.target.value })} />
                    </PremiumField>
                  </div>
                  <PremiumField label="Residential address">
                    <Input className={FIELD_CLASS} value={staffForm.address ?? ''} onChange={(event) => setStaffForm({ ...staffForm, address: event.target.value })} placeholder="Street, city, state" />
                  </PremiumField>
                </div>

                <div className="space-y-3">
                  <PremiumSection icon={<Shield className="h-3.5 w-3.5" />} title="Guarantor" hint="Emergency / guarantor contact" />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <PremiumField label="Guarantor name">
                      <Input className={FIELD_CLASS} value={staffForm.guarantor_name ?? ''} onChange={(event) => setStaffForm({ ...staffForm, guarantor_name: event.target.value })} placeholder="Full name" />
                    </PremiumField>
                    <PremiumField label="Guarantor phone">
                      <Input className={FIELD_CLASS} value={staffForm.guarantor_phone ?? ''} onChange={(event) => setStaffForm({ ...staffForm, guarantor_phone: event.target.value })} placeholder="Phone number" />
                    </PremiumField>
                  </div>
                  <PremiumField label="Guarantor address">
                    <Input className={FIELD_CLASS} value={staffForm.guarantor_address ?? ''} onChange={(event) => setStaffForm({ ...staffForm, guarantor_address: event.target.value })} placeholder="Street, city, state" />
                  </PremiumField>
                </div>

                <div className="space-y-3">
                  <PremiumSection icon={<Building2 className="h-3.5 w-3.5" />} title="Assigned branches" hint="Branch access for this staff member" />
                  <BranchPicker
                    branches={branches}
                    selected={staffForm.branch_ids ?? []}
                    onChange={(branch_ids) => setStaffForm((prev) => ({ ...prev, branch_ids }))}
                  />
                </div>

                <div className="space-y-3">
                  <PremiumSection icon={<Users className="h-3.5 w-3.5" />} title="Access & roles" hint="Select one or more roles for this staff member" />
                  <RolePicker
                    roles={rolesQuery.data?.data ?? []}
                    selected={staffForm.roles ?? []}
                    allowSuperAdmin={isSuperAdmin}
                    onChange={(roles) => setStaffForm((prev) => ({ ...prev, roles }))}
                  />
                  {(staffForm.roles ?? []).includes('Sales Representative') && !staffForm.department_id && (
                    <p className="text-[11px] font-medium text-destructive">Sales Representatives must be assigned to a department above.</p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-surface-elevated/60 px-6 py-4">
              <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Fields marked <span className="text-primary">*</span> are required</p>
              <div className="flex items-center gap-2">
                <Button variant="outline" className="rounded-xl" onClick={() => setDrawer(null)}>Cancel</Button>
                <Button
                  className="rounded-xl px-5 shadow-[0_10px_24px_-12px_rgba(139,92,246,0.8)]"
                  loading={updateStaff.isPending}
                  disabled={
                    !staffForm.name.trim()
                    || !staffForm.email.trim()
                    || ((staffForm.password ?? '').length > 0 && (staffForm.password ?? '').length < 8)
                    || ((staffForm.roles ?? []).includes('Sales Representative') && !staffForm.department_id)
                  }
                  onClick={() => updateStaff.mutate()}
                >
                  Save changes
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {(deptOpen || drawer?.kind === 'dept-edit') && (() => {
        const editingDept = drawer?.kind === 'dept-edit' ? drawer.department : null
        const isEdit = editingDept !== null
        return (
          <Dialog open={isEdit || deptOpen} onOpenChange={(open) => {
            if (!open) { setDeptOpen(false); setDrawer(null) }
          }}>
            <DialogContent className="flex max-h-[90vh] max-w-xl flex-col gap-0 overflow-hidden rounded-3xl border border-border/70 bg-card p-0 shadow-[0_36px_90px_-48px_rgba(0,0,0,0.85)]">
              <div className="relative shrink-0 border-b border-border/70 bg-gradient-to-r from-primary/[0.10] via-surface-elevated to-background px-6 py-5 pr-12">
                <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-primary/10 blur-3xl" />
                <div className="relative flex items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary shadow-sm">
                    <Building2 className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-primary">
                      {isEdit ? 'Department directory · edit' : 'Department directory · new record'}
                    </p>
                    <DialogTitle className="mt-0.5 text-lg font-black tracking-tight text-foreground">
                      {isEdit ? 'Edit department' : 'Add department'}
                    </DialogTitle>
                    <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
                      Organise teams, staff and products by department and branch.
                    </DialogDescription>
                  </div>
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-6 [scrollbar-width:thin]">
                <div className="space-y-3">
                  <PremiumSection icon={<Building2 className="h-3.5 w-3.5" />} title="Details" hint="Name, short code & description" />
                  <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
                    <PremiumField label="Department name" required>
                      <Input className={FIELD_CLASS} value={deptForm.name} onChange={(event) => setDeptForm({ ...deptForm, name: event.target.value })} placeholder="e.g. Retail Operations" />
                    </PremiumField>
                    <PremiumField label="Code" hint="Short identifier">
                      <Input className={cn(FIELD_CLASS, 'font-mono uppercase')} value={deptForm.code ?? ''} onChange={(event) => setDeptForm({ ...deptForm, code: event.target.value })} placeholder="e.g. RET" />
                    </PremiumField>
                  </div>
                  <PremiumField label="Description">
                    <Textarea
                      value={deptForm.description ?? ''}
                      onChange={(event) => setDeptForm({ ...deptForm, description: event.target.value })}
                      placeholder="Optional notes about this department"
                      className="min-h-[76px] rounded-xl border-border/70 bg-surface-sunken/50 text-sm shadow-sm focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/20"
                    />
                  </PremiumField>
                </div>

                <div className="space-y-3">
                  <PremiumSection icon={<ShieldCheck className="h-3.5 w-3.5" />} title="Assigned branches" hint="Leave all unselected to share across every branch" />
                  <BranchPicker
                    branches={branches}
                    selected={deptForm.branch_ids ?? []}
                    onChange={(branch_ids) => setDeptForm((prev) => ({ ...prev, branch_ids }))}
                  />
                  <p className="text-[10px] leading-4 text-muted-foreground">
                    Departments assigned to a branch appear only when that branch is active; unassigned departments are available business-wide.
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border/70 bg-surface-elevated/60 px-6 py-4">
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Fields marked <span className="text-primary">*</span> are required</p>
                <div className="flex items-center gap-2">
                  <Button variant="outline" className="rounded-xl" onClick={() => { setDeptOpen(false); setDrawer(null) }}>Cancel</Button>
                  {isEdit ? (
                    <Button
                      className="rounded-xl px-5"
                      loading={updateDepartment.isPending}
                      disabled={!deptForm.name.trim()}
                      onClick={() => updateDepartment.mutate()}
                    >
                      Save changes
                    </Button>
                  ) : (
                    <Button
                      className="rounded-xl px-5"
                      loading={createDepartment.isPending}
                      disabled={!deptForm.name.trim()}
                      onClick={() => createDepartment.mutate()}
                    >
                      <Plus className="h-4 w-4" /> Create department
                    </Button>
                  )}
                </div>
              </div>
            </DialogContent>
          </Dialog>
        )
      })()}

      <Dialog open={drawer !== null} onOpenChange={(open) => !open && setDrawer(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>{drawerTitle}</DialogTitle></DialogHeader>
          {drawer?.kind === 'staff-department' && (
            <div className="grid gap-3">
              <p className="text-sm text-muted-foreground">Current: {drawer.staff.department ?? 'Unassigned'}</p>
              <Select value={newDeptForStaff || 'none'} onValueChange={setNewDeptForStaff}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Unassigned</SelectItem>{deptRows.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent>
              </Select>
              <Button loading={changeDepartment.isPending} onClick={() => changeDepartment.mutate()}>Change department</Button>
            </div>
          )}
          {drawer?.kind === 'staff-activity' && (() => {
            const perf = data?.performance.find((item) => item.id === drawer.staff.id)
            return (
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border p-3"><p className="text-[9px] uppercase text-muted-foreground">Sales</p><p className="font-mono font-bold">{formatCurrency(perf?.sales ?? 0)}</p></div>
                <div className="rounded-xl border p-3"><p className="text-[9px] uppercase text-muted-foreground">Orders</p><p className="font-mono font-bold">{perf?.orders ?? 0}</p></div>
                <div className="rounded-xl border p-3"><p className="text-[9px] uppercase text-muted-foreground">Shifts</p><p className="font-mono font-bold">{perf?.shifts ?? 0}</p></div>
              </div>
            )
          })()}
          {drawer?.kind === 'staff-documents' && (
            <div className="space-y-3">
              <div className="grid gap-2 rounded-xl border border-border p-3">
                <p className="text-xs font-semibold">Upload a document</p>
                <Input value={documentTitle} onChange={(event) => setDocumentTitle(event.target.value)} placeholder="Document title" />
                <Input type="file" accept=".jpg,.jpeg,.png,.pdf,.doc,.docx,.webp" onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)} />
                <Button loading={uploadDocument.isPending} disabled={!documentTitle || !documentFile} onClick={() => uploadDocument.mutate()}>Upload</Button>
              </div>
              {((drawerData.data as { data?: Array<{ id: number; title: string; original_name?: string | null; path: string }> })?.data ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">No documents uploaded yet.</p>
              )}
              {((drawerData.data as { data?: StaffDocument[] })?.data ?? []).map((document) => (
                <div key={document.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-sm">
                  <button type="button" onClick={() => setPreviewDoc(document)} className="flex min-w-0 items-center gap-2 hover:text-primary">
                    <FileText className="h-4 w-4 shrink-0 text-primary" />
                    <span className="truncate font-medium">{document.title}</span>
                    <span className="truncate text-xs text-muted-foreground">{document.original_name ?? 'File'}</span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setPreviewDoc(document)}><Eye className="h-3.5 w-3.5" /> Preview</Button>
                    <Button variant="ghost" size="sm" loading={removeDocument.isPending} onClick={() => removeDocument.mutate(document.id)}>Remove</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {(drawer?.kind === 'dept-staff' || drawer?.kind === 'dept-products' || drawer?.kind === 'dept-transactions') && (
            <div className="space-y-1">
              {drawer.kind === 'dept-staff' && (drawer.department.staff_members ?? []).map((member) => (
                <div key={member.id} className="rounded-lg border p-2 text-sm">{member.name} · {member.email}</div>
              ))}
              {drawer.kind === 'dept-products' && ((drawerData.data as { data?: Array<{ id: number; name: string; sku?: string | null }> })?.data ?? []).map((product) => (
                <div key={product.id} className="rounded-lg border p-2 text-sm">{product.name} · {product.sku ?? '—'}</div>
              ))}
              {drawer.kind === 'dept-transactions' && ((drawerData.data as { data?: Array<{ id: number; sale_reference?: string | null; quantity: number; total: number }> })?.data ?? []).map((row) => (
                <div key={row.id} className="flex justify-between rounded-lg border p-2 text-sm"><span>{row.sale_reference ?? 'Sale'}</span><span className="font-mono">{formatCurrency(row.total)}</span></div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDrawer(null)}>Close</Button>
            {drawer?.kind === 'staff-edit' && (
              <Button
                loading={updateStaff.isPending}
                disabled={(staffForm.roles ?? []).includes('Sales Representative') && !staffForm.department_id}
                onClick={() => updateStaff.mutate()}
              >
                Save changes
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={engagementOpen} onOpenChange={setEngagementOpen}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>Staff engagement</DialogTitle></DialogHeader>
          <Tabs value={engagementTab} onValueChange={(value) => setEngagementTab(value as typeof engagementTab)}>
            <TabsList>
              <TabsTrigger value="announcements"><Bell className="h-3.5 w-3.5" /> Announcements</TabsTrigger>
              <TabsTrigger value="queries"><Shield className="h-3.5 w-3.5" /> Queries</TabsTrigger>
              <TabsTrigger value="tasks"><ClipboardCheck className="h-3.5 w-3.5" /> Tasks</TabsTrigger>
              <TabsTrigger value="comments"><MessageSquare className="h-3.5 w-3.5" /> Comments</TabsTrigger>
            </TabsList>
            <TabsContent value="announcements" className="space-y-3">
              <div className="grid gap-2">
                <Input value={announcement.title} onChange={(event) => setAnnouncement({ ...announcement, title: event.target.value })} placeholder="Title" />
                <Textarea value={announcement.body} onChange={(event) => setAnnouncement({ ...announcement, body: event.target.value })} placeholder="Message" rows={3} />
                <Select value={announcement.audience} onValueChange={(value) => setAnnouncement({ ...announcement, audience: value })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="all">All staff</SelectItem><SelectItem value="branch">Branch</SelectItem><SelectItem value="department">Department</SelectItem></SelectContent>
                </Select>
                {announcement.audience === 'department' && (
                  <Select value={announcement.department_id || 'none'} onValueChange={(value) => setAnnouncement({ ...announcement, department_id: value === 'none' ? '' : value })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="none">Select department</SelectItem>{deptRows.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent>
                  </Select>
                )}
                <EngagementDocumentPicker files={engagementDocs} onChange={setEngagementDocs} />
                <Button loading={createAnnouncement.isPending} onClick={() => createAnnouncement.mutate()}>Post announcement</Button>
              </div>
              {(announcements.data?.data ?? []).map((item) => (
                <div key={item.id} className="space-y-1.5 rounded-lg border p-2 text-sm">
                  <p><strong>{item.title}</strong> · {item.audience} · {item.body}</p>
                  <EngagementDocumentList documents={item.documents} />
                </div>
              ))}
            </TabsContent>
            <TabsContent value="queries" className="space-y-3">
              <div className="grid gap-2">
                <Select value={queryForm.staff_id || 'none'} onValueChange={(value) => setQueryForm({ ...queryForm, staff_id: value === 'none' ? '' : value })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="none">Select staff</SelectItem>{staffRows.map((member) => <SelectItem key={member.id} value={String(member.id)}>{member.name}</SelectItem>)}</SelectContent>
                </Select>
                <Input value={queryForm.title} onChange={(event) => setQueryForm({ ...queryForm, title: event.target.value })} placeholder="Subject" />
                <Textarea value={queryForm.message} onChange={(event) => setQueryForm({ ...queryForm, message: event.target.value })} placeholder="Query" rows={3} />
                <EngagementDocumentPicker files={engagementDocs} onChange={setEngagementDocs} />
                <Button loading={createQuery.isPending} onClick={() => createQuery.mutate()}>Issue query</Button>
              </div>
              {(queries.data?.data ?? []).map((item) => (
                <div key={item.id} className="space-y-1.5 rounded-lg border p-2 text-sm">
                  <p><strong>{item.title}</strong> · {item.staff_name} · {item.status}{item.response ? ` · ${item.response}` : ''}</p>
                  <EngagementDocumentList documents={item.documents} />
                </div>
              ))}
            </TabsContent>
            <TabsContent value="tasks" className="space-y-3">
              {canAssignTask && (
                <div className="grid gap-2">
                  <Select value={taskForm.staff_id || 'none'} onValueChange={(value) => setTaskForm({ ...taskForm, staff_id: value === 'none' ? '' : value })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="none">Select staff</SelectItem>{staffRows.map((member) => <SelectItem key={member.id} value={String(member.id)}>{member.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Input value={taskForm.title} onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })} placeholder="Task title" />
                  <Textarea value={taskForm.description} onChange={(event) => setTaskForm({ ...taskForm, description: event.target.value })} placeholder="Description" rows={3} />
                  <Input type="date" value={taskForm.due_date} onChange={(event) => setTaskForm({ ...taskForm, due_date: event.target.value })} />
                  <EngagementDocumentPicker files={engagementDocs} onChange={setEngagementDocs} />
                  <Button loading={createTask.isPending} onClick={() => createTask.mutate()}>Assign task</Button>
                </div>
              )}
              {(tasks.data?.data ?? []).map((item) => {
                const status = item.status ?? 'assigned'
                return (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface-elevated px-3 py-2.5 text-sm transition-colors hover:border-primary/40">
                    <button type="button" onClick={() => openTaskDetails(item.id)} className="min-w-0 flex-1 text-left">
                      <span className="block truncate font-semibold text-foreground">{item.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {item.staff_name ?? 'Unassigned'}{item.due_date ? ` · due ${formatDate(item.due_date)}` : ''}
                        {item.report ? ` · ${item.report}` : ''}
                      </span>
                    </button>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={status} />
                      <Button size="sm" variant="outline" onClick={() => openTaskDetails(item.id)}>
                        <Eye className="h-3.5 w-3.5" /> View details
                      </Button>
                    </div>
                  </div>
                )
              })}
            </TabsContent>
            <TabsContent value="comments" className="space-y-3">
              <div className="grid gap-2">
                <Select value={commentForm.type} onValueChange={(value) => setCommentForm({ ...commentForm, type: value })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="comment">Comment</SelectItem><SelectItem value="complaint">Complaint</SelectItem></SelectContent>
                </Select>
                <Input value={commentForm.title} onChange={(event) => setCommentForm({ ...commentForm, title: event.target.value })} placeholder="Title" />
                <Textarea value={commentForm.body} onChange={(event) => setCommentForm({ ...commentForm, body: event.target.value })} placeholder="Message" rows={3} />
                <EngagementDocumentPicker files={engagementDocs} onChange={setEngagementDocs} />
                <Button loading={createComment.isPending} onClick={() => createComment.mutate()}>Submit</Button>
              </div>
              {(comments.data?.data ?? []).map((item) => (
                <div key={item.id} className="space-y-1.5 rounded-lg border p-2 text-sm">
                  <p><strong>{item.title ?? item.type}</strong> · {item.staff_name} · {item.body}{item.response ? ` · ${item.response}` : ''}</p>
                  <EngagementDocumentList documents={item.documents} />
                </div>
              ))}
            </TabsContent>
          </Tabs>
          <DialogFooter><Button variant="outline" onClick={() => setEngagementOpen(false)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={taskDetailsId !== null} onOpenChange={(open) => { if (!open) closeTaskDetails() }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {(() => {
            const item = (tasks.data?.data ?? []).find((t) => t.id === taskDetailsId)
            if (!item) return null
            const status = item.status ?? 'assigned'
            const showSubmit = item.staff_id === currentUserId && ['assigned', 'returned'].includes(status)
            const showReview = canComplete && status === 'submitted'
            const timeline = [
              { label: 'Assigned to', value: item.staff_name ?? '—' },
              { label: 'Due date', value: item.due_date ? formatDate(item.due_date) : '—' },
              { label: 'Submitted', value: item.submitted_at ? formatDateTime(item.submitted_at) : '—' },
              { label: 'Reviewed', value: item.reviewed_at ? formatDateTime(item.reviewed_at) : '—' },
            ]
            return (
              <>
                <DialogHeader className="space-y-2 border-b border-border/70 pb-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
                    <div className="min-w-0">
                      <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Task details</span>
                      <DialogTitle className="mt-1 text-lg leading-tight">{item.title ?? 'Task'}</DialogTitle>
                      <DialogDescription>Task #{item.id} · {item.staff_name ?? 'Unassigned'}</DialogDescription>
                    </div>
                    <StatusBadge status={status} />
                  </div>
                </DialogHeader>

                <div className="grid gap-4">
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-surface-sunken/40 p-3 sm:grid-cols-4">
                    {timeline.map((entry) => (
                      <div key={entry.label} className="min-w-0">
                        <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{entry.label}</p>
                        <p className="mt-1 truncate text-xs font-medium text-foreground" title={entry.value}>{entry.value}</p>
                      </div>
                    ))}
                  </div>

                  <section className="space-y-1.5">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Description</h4>
                    <p className="whitespace-pre-wrap text-sm text-foreground">{item.description || 'No description provided.'}</p>
                  </section>

                  <section className="space-y-1.5 rounded-xl border border-border/70 bg-surface-elevated p-3">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Submitted report</h4>
                    {item.report ? (
                      <p className="whitespace-pre-wrap text-sm text-foreground">{item.report}</p>
                    ) : (
                      <p className="text-xs text-muted-foreground">No report has been submitted yet.</p>
                    )}
                  </section>

                  <section className="space-y-2">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Documents & evidence</h4>
                    {item.documents?.length ? (
                      <div className="space-y-2">
                        <EngagementDocumentList documents={item.documents} />
                        <p className="font-mono text-[9px] text-muted-foreground">Click a document to preview or open it.</p>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">No documents attached.</p>
                    )}
                  </section>

                  {item.review_notes && (
                    <section className="space-y-1.5 rounded-xl border border-warning/40 bg-warning/10 p-3">
                      <h4 className="font-mono text-[10px] uppercase tracking-wider text-warning">Review note</h4>
                      <p className="whitespace-pre-wrap text-sm">{item.review_notes}</p>
                    </section>
                  )}

                  {showSubmit && (
                    <section className="space-y-2 rounded-xl border border-dashed border-primary/40 bg-surface-sunken/30 p-3">
                      <h4 className="font-mono text-[10px] uppercase tracking-wider text-primary">Submit completion evidence</h4>
                      {item.documents?.length ? <EngagementDocumentList documents={item.documents} /> : null}
                      <Textarea value={taskReport} onChange={(event) => setTaskReport(event.target.value)} placeholder="Describe how the task was completed..." rows={3} />
                      <EngagementDocumentPicker files={taskFiles} onChange={setTaskFiles} />
                      <Button
                        size="sm"
                        disabled={!taskReport.trim() || taskFiles.length === 0}
                        loading={submitTask.isPending}
                        onClick={() => submitTask.mutate(item.id)}
                      >
                        Submit report & evidence
                      </Button>
                    </section>
                  )}

                  {(showReview || (canComplete && !['completed', 'cancelled'].includes(status))) && (
                    <section className="space-y-2 rounded-xl border border-border/70 bg-surface-sunken/30 p-3">
                      <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Admin review</h4>
                      <p className="text-xs text-muted-foreground">Review the submitted report and evidence documents above before deciding.</p>
                      <Input
                        value={reviewNotes[item.id] ?? ''}
                        onChange={(event) => setReviewNotes((p) => ({ ...p, [item.id]: event.target.value }))}
                        placeholder="Review note (optional)"
                      />
                      <div className="flex flex-wrap gap-2">
                        {showReview && (
                          <>
                            <Button size="sm" loading={reviewTask.isPending} onClick={() => reviewTask.mutate({ id: item.id, decision: 'completed', notes: reviewNotes[item.id] })}>
                              Mark completed
                            </Button>
                            <Button size="sm" variant="outline" loading={reviewTask.isPending} onClick={() => reviewTask.mutate({ id: item.id, decision: 'returned', notes: reviewNotes[item.id] })}>
                              Return
                            </Button>
                          </>
                        )}
                        {canComplete && !['completed', 'cancelled'].includes(status) && (
                          <Button size="sm" variant="destructive" loading={reviewTask.isPending} onClick={() => reviewTask.mutate({ id: item.id, decision: 'cancelled', notes: reviewNotes[item.id] })}>
                            Cancel task
                          </Button>
                        )}
                      </div>
                    </section>
                  )}
                </div>

                <DialogFooter className="border-t border-border/70 pt-4">
                  <Button variant="outline" onClick={closeTaskDetails}>Close</Button>
                </DialogFooter>
              </>
            )
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={engagementDetail !== null} onOpenChange={(open) => !open && setEngagementDetail(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {engagementDetail && (
            <>
              <DialogHeader className="space-y-2 border-b border-border/70 pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
                  <div className="min-w-0">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{engagementDetail.kind} details</span>
                    <DialogTitle className="mt-1 text-lg leading-tight">{engagementDetail.title}</DialogTitle>
                    <DialogDescription>
                      {[engagementDetail.who, engagementDetail.date ? formatDateTime(engagementDetail.date) : null].filter(Boolean).join(' · ') || 'Engagement record'}
                    </DialogDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{engagementDetail.kind}</Badge>
                    {engagementDetail.status ? <StatusBadge status={engagementDetail.status} /> : null}
                  </div>
                </div>
              </DialogHeader>
              <div className="grid gap-4">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-surface-sunken/40 p-3 sm:grid-cols-3">
                  <div><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Type</p><p className="mt-1 text-xs font-medium">{engagementDetail.kind}</p></div>
                  <div><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Staff / Audience</p><p className="mt-1 text-xs font-medium">{engagementDetail.who || '—'}</p></div>
                  <div><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Date</p><p className="mt-1 text-xs font-medium">{engagementDetail.date ? formatDateTime(engagementDetail.date) : '—'}</p></div>
                </div>
                <section className="space-y-1.5">
                  <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Details</h4>
                  <p className="whitespace-pre-wrap rounded-xl border border-border/70 bg-surface-elevated p-3 text-sm text-foreground">{engagementDetail.body || 'No details provided.'}</p>
                </section>
                {engagementDetail.documents?.length ? (
                  <section className="space-y-2">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Documents & evidence</h4>
                    <EngagementDocumentList documents={engagementDetail.documents} />
                  </section>
                ) : null}
              </div>
              <DialogFooter className="gap-2 border-t border-border/70 pt-4">
                {engagementDetail.taskId != null ? (
                  <Button onClick={() => { const id = engagementDetail.taskId!; setEngagementDetail(null); openTaskDetails(id); }}>
                    <ClipboardCheck className="h-4 w-4" /> Open task
                  </Button>
                ) : null}
                <Button variant="outline" onClick={() => setEngagementDetail(null)}>Close</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={previewDoc !== null} onOpenChange={(open) => !open && setPreviewDoc(null)}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{previewDoc?.title ?? 'Document preview'}</DialogTitle>
            <DialogDescription>{previewDoc?.original_name ?? 'Staff document'}</DialogDescription>
          </DialogHeader>
          {previewDoc && (
            <div className="min-h-64 rounded-xl border border-border bg-surface-sunken p-3">
              {previewDoc.mime?.startsWith('image/') ? (
                <img src={previewDoc.path} alt={previewDoc.title} className="mx-auto max-h-[65vh] max-w-full rounded-lg object-contain" />
              ) : previewDoc.mime === 'application/pdf' || previewDoc.path.toLowerCase().endsWith('.pdf') ? (
                <iframe src={previewDoc.path} title={previewDoc.title} className="h-[65vh] w-full rounded-lg" />
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                  <FileText className="h-10 w-10 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">This file type cannot be previewed inline.</p>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            {previewDoc && <Button variant="outline" onClick={() => window.open(previewDoc.path, '_blank')}>Open in new tab</Button>}
            <Button onClick={() => setPreviewDoc(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function PackageIcon() {
  return <Receipt className="h-3.5 w-3.5" />
}

function ProfilePhotoField({
  file,
  existingUrl,
  name,
  onChange,
}: {
  file: File | null | undefined
  existingUrl?: string | null
  name: string
  onChange: (file: File | null) => void
}) {
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview)
    }
  }, [preview])

  const initials = name.split(' ').filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase() || 'ST'
  const src = preview ?? existingUrl ?? undefined

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-b from-surface-elevated to-card p-5 shadow-[0_14px_36px_-28px_rgba(0,0,0,0.65)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-br from-primary/25 via-info/10 to-transparent" />
      <div className="relative flex flex-col items-center gap-3">
        <div className="relative mt-4">
          <Avatar className="h-28 w-28 border-4 border-card shadow-[0_12px_30px_-12px_rgba(0,0,0,0.55)]">
            {src && <AvatarImage src={src} alt={name || 'Staff photo'} className="object-cover" />}
            <AvatarFallback className="bg-gradient-to-br from-primary to-primary/60 text-2xl font-black text-primary-foreground">{initials}</AvatarFallback>
          </Avatar>
          <span className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow-sm">
            <Camera className="h-3.5 w-3.5" />
          </span>
        </div>
        <div className="text-center">
          <p className="truncate text-sm font-bold text-foreground">{name || 'New staff member'}</p>
          <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">Profile photo</p>
        </div>
        <label className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary transition-all hover:border-primary/60 hover:bg-primary/15">
          <Camera className="h-3.5 w-3.5" />
          {file ? 'Change photo' : 'Upload photo'}
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => onChange(event.target.files?.[0] ?? null)}
          />
        </label>
        <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">JPG / PNG · max 4 MB</p>
      </div>
    </div>
  )
}

function BranchPicker({
  branches,
  selected,
  onChange,
}: {
  branches: import('@/lib/api/endpoints/business').Branch[]
  selected: number[]
  onChange: (next: number[]) => void
}) {
  if (branches.length === 0) {
    return <p className="text-xs text-muted-foreground">No branches available.</p>
  }
  const toggle = (id: number) => {
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  }
  return (
    <div className="flex flex-wrap gap-2">
      {branches.map((branch) => {
        const active = selected.includes(branch.id)
        return (
          <button
            key={branch.id}
            type="button"
            onClick={() => toggle(branch.id)}
            aria-pressed={active}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-all',
              active
                ? 'border-primary/50 bg-primary/15 text-primary shadow-[0_0_0_1px_rgba(139,92,246,0.15)]'
                : 'border-border/70 bg-surface-sunken/40 text-muted-foreground hover:border-primary/30 hover:text-foreground',
            )}
          >
            {active ? <BadgeCheck className="h-3.5 w-3.5" /> : <Building2 className="h-3.5 w-3.5" />}
            {branch.name}
          </button>
        )
      })}
    </div>
  )
}

function RolePicker({
  roles,
  selected,
  allowSuperAdmin,
  onChange,
}: {
  roles: import('@/lib/api/endpoints/staff').Role[]
  selected: string[]
  allowSuperAdmin: boolean
  onChange: (next: string[]) => void
}) {
  const options = roles.filter((role) => allowSuperAdmin || role.name !== 'Super Admin')

  if (options.length === 0) {
    return <p className="text-xs text-muted-foreground">No roles available.</p>
  }

  const toggle = (name: string) => {
    onChange(selected.includes(name) ? selected.filter((r) => r !== name) : [...selected, name])
  }

  return (
    <div className="grid gap-1.5 sm:grid-cols-2">
      {options.map((role) => {
        const active = selected.includes(role.name)
        return (
          <button
            key={role.id}
            type="button"
            onClick={() => toggle(role.name)}
            aria-pressed={active}
            className={cn(
              'flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors',
              active
                ? 'border-primary/50 bg-primary/10 text-primary'
                : 'border-border/70 bg-surface-sunken/40 text-muted-foreground hover:border-primary/30 hover:text-foreground',
            )}
          >
            <span className={cn(
              'grid h-4 w-4 shrink-0 place-items-center rounded border transition-colors',
              active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background',
            )}>
              {active && <BadgeCheck className="h-3 w-3" />}
            </span>
            <span className="truncate">{role.name}</span>
          </button>
        )
      })}
    </div>
  )
}
