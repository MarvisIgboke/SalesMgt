import { useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  BookOpen,
  CircleDollarSign,
  HandCoins,
  Plus,
  Scale,
  Wallet,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Pagination } from '@/components/common/pagination'
import { LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { accountingApi, type AccountingEntry, type Income } from '@/lib/api/endpoints/accounting'
import { expensesApi, type Expense } from '@/lib/api/endpoints/expenses'
import { customerDepositApi, type CustomerDeposit } from '@/lib/api/endpoints/customer-deposits'
import { pettyCashApi, type PettyCashTransaction } from '@/lib/api/endpoints/petty-cash'
import { salesApi, type SaleListItem } from '@/lib/api/endpoints/sales'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber, triggerDownload } from '@/lib/utils'
import { exportActivityPdf, printActivityReport, type ActivityExportConfig } from '@/features/staff/staff-activity-export'

type ViewMode = 'cards' | 'table'
type IncomeFilter = 'all' | 'sales_payments' | 'customer_deposits' | 'manual_income'
type ExpenseFilter = 'all' | 'expense_entries' | 'salary' | 'supplier_po' | 'customer_debit'

function ViewSwitch({ value, onChange }: { value: ViewMode; onChange: (v: ViewMode) => void }) {
  return (
    <div className="inline-flex items-center rounded-xl border border-border/70 bg-background/80 p-1 shadow-sm backdrop-blur">
      <Button type="button" size="sm" variant={value === 'cards' ? 'default' : 'ghost'} className="h-8 rounded-lg px-3 text-xs" onClick={() => onChange('cards')}>Cards</Button>
      <Button type="button" size="sm" variant={value === 'table' ? 'default' : 'ghost'} className="h-8 rounded-lg px-3 text-xs" onClick={() => onChange('table')}>Table</Button>
    </div>
  )
}

function Kpi({
  label,
  value,
  tone,
  icon,
  hint,
  glow = 'from-primary/10',
}: {
  label: string
  value: string
  tone: string
  icon: ReactNode
  hint?: string
  glow?: string
}) {
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-b from-surface-elevated to-background p-4 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-28px_rgba(0,0,0,0.55)]">
      <div className={cn('pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br to-transparent blur-2xl', glow)} />
      <div className="relative flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</span>
        <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl border border-border/60 bg-background/80 shadow-sm', tone)}>{icon}</span>
      </div>
      <p className={cn('relative mt-3 font-mono text-2xl font-bold tracking-tight', tone)}>{value}</p>
      {hint ? <p className="relative mt-1 text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function money(value: number | null | undefined) {
  return formatCurrency(Number(value ?? 0))
}

export function AccountingPage() {
  const { can } = usePermissions()
  const canView = can('accounting.view') || can('income.view')
  const canCreateIncome = can('income.create')
  const canManageSalary = can('salary.manage')
  const canApproveExpense = can('expenses.approve') || can('finance.payment_approve')
  const canCreateExpense = can('expenses.create') || can('accounting.view')
  const queryClient = useQueryClient()

  const [incomeOpen, setIncomeOpen] = useState(false)
  const [salaryOpen, setSalaryOpen] = useState(false)
  const [expenseOpen, setExpenseOpen] = useState(false)
  const [pettyFundOpen, setPettyFundOpen] = useState(false)
  const [pettyWithdrawOpen, setPettyWithdrawOpen] = useState(false)
  const [pettyAccountOpen, setPettyAccountOpen] = useState(false)

  const [activeTab, setActiveTab] = useState<'income' | 'expenses' | 'ledger' | 'petty-cash'>('income')
  const [incomeFilter, setIncomeFilter] = useState<IncomeFilter>('all')
  const [expenseFilter, setExpenseFilter] = useState<ExpenseFilter>('all')
  const [incomeView, setIncomeView] = useState<ViewMode>('table')
  const [expenseView, setExpenseView] = useState<ViewMode>('table')
  const [ledgerView, setLedgerView] = useState<ViewMode>('table')
  const [pettyView, setPettyView] = useState<ViewMode>('table')

  const [incomePage, setIncomePage] = useState(1)
  const [depositPage, setDepositPage] = useState(1)
  const [expensePage, setExpensePage] = useState(1)
  const [ledgerPage, setLedgerPage] = useState(1)
  const [pettyPage, setPettyPage] = useState(1)

  const [pettyFrom, setPettyFrom] = useState('')
  const [pettyTo, setPettyTo] = useState('')
  const [pettyCategory, setPettyCategory] = useState('all')
  const [pettyAccountId, setPettyAccountId] = useState<string>('')
  const [showPettyDates, setShowPettyDates] = useState(false)

  const [incomeForm, setIncomeForm] = useState({
    income_category_id: '',
    description: '',
    amount: '',
    income_date: new Date().toISOString().slice(0, 10),
  })
  const [incomeReceipt, setIncomeReceipt] = useState<File | null>(null)
  const [expenseForm, setExpenseForm] = useState({
    description: '',
    amount: '',
    category: '',
    date: new Date().toISOString().slice(0, 10),
  })
  const [expenseReceipt, setExpenseReceipt] = useState<File | null>(null)
  const [salaryForm, setSalaryForm] = useState({ staff_id: '', salary_month: new Date().toISOString().slice(0, 7) + '-01' })
  const [pettyFundForm, setPettyFundForm] = useState({ amount: '', date: new Date().toISOString().slice(0, 10), description: '' })
  const [pettyWithdrawForm, setPettyWithdrawForm] = useState({ amount: '', date: new Date().toISOString().slice(0, 10), category: '', payee: '', description: '' })
  const [pettyAccountForm, setPettyAccountForm] = useState({ code: '', name: '', opening_balance: '', float_limit: '', custodian_id: '' })

  const summaryQuery = useQuery({ queryKey: ['accounting', 'summary'], queryFn: () => accountingApi.summary(), enabled: canView })
  const incomesQuery = useQuery({ queryKey: ['accounting', 'incomes', incomePage], queryFn: () => accountingApi.incomes({ page: incomePage, per_page: LIST_PAGE_SIZE }), enabled: canView, placeholderData: (p) => p })
  const depositsQuery = useQuery({ queryKey: ['accounting', 'deposits', depositPage], queryFn: () => customerDepositApi.list({ page: depositPage, per_page: LIST_PAGE_SIZE }), enabled: canView, placeholderData: (p) => p })
  const salesQuery = useQuery({ queryKey: ['accounting', 'sales-payments'], queryFn: () => salesApi.list({ page: 1, per_page: LIST_PAGE_SIZE }), enabled: canView, placeholderData: (p) => p })
  const expensesQuery = useQuery({ queryKey: ['accounting', 'expenses', expensePage], queryFn: () => expensesApi.list({ page: expensePage, per_page: LIST_PAGE_SIZE }), enabled: canView, placeholderData: (p) => p })
  const approvalsQuery = useQuery({ queryKey: ['accounting', 'expense-approvals'], queryFn: () => expensesApi.approvals({ page: 1, per_page: LIST_PAGE_SIZE }), enabled: canView && canApproveExpense, placeholderData: (p) => p })
  const ledgerQuery = useQuery({ queryKey: ['accounting', 'ledger', ledgerPage], queryFn: () => accountingApi.ledger({ page: ledgerPage, per_page: LIST_PAGE_SIZE }), enabled: canView, placeholderData: (p) => p })
  const salariesQuery = useQuery({ queryKey: ['accounting', 'salaries'], queryFn: () => accountingApi.salaries(), enabled: canView })
  const categoriesQuery = useQuery({ queryKey: ['accounting', 'income-categories'], queryFn: () => accountingApi.incomeCategories(), enabled: canCreateIncome })
  const expenseCategoriesQuery = useQuery({ queryKey: ['expenses', 'categories'], queryFn: () => expensesApi.categories(), enabled: canView })

  const pettyAccountsQuery = useQuery({ queryKey: ['petty-cash', 'accounts'], queryFn: () => pettyCashApi.accounts(), enabled: canView })
  const pettyAccounts = pettyAccountsQuery.data?.data ?? []
  const activePettyId = pettyAccountId || (pettyAccounts[0]?.id ? String(pettyAccounts[0].id) : '')
  const pettyTxQuery = useQuery({
    queryKey: ['petty-cash', 'transactions', activePettyId, pettyPage, pettyFrom, pettyTo, pettyCategory],
    queryFn: () => pettyCashApi.transactions({
      account_id: activePettyId ? Number(activePettyId) : undefined,
      page: pettyPage,
      per_page: LIST_PAGE_SIZE,
      from: pettyFrom || undefined,
      to: pettyTo || undefined,
      type: pettyCategory === 'all' || pettyCategory === 'topup' || pettyCategory === 'disbursement' ? (pettyCategory === 'all' ? undefined : pettyCategory) : undefined,
    }),
    enabled: canView,
    placeholderData: (p) => p,
  })

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['accounting'] })
    void queryClient.invalidateQueries({ queryKey: ['expenses'] })
    void queryClient.invalidateQueries({ queryKey: ['petty-cash'] })
  }

  const createIncome = useMutation({
    mutationFn: () => {
      const input = {
        income_category_id: Number(incomeForm.income_category_id),
        description: incomeForm.description,
        amount: Number(incomeForm.amount),
        income_date: incomeForm.income_date,
      }
      if (!incomeReceipt) return accountingApi.createIncome(input)
      const form = new FormData()
      Object.entries(input).forEach(([k, v]) => form.append(k, String(v)))
      form.append('receipt', incomeReceipt)
      return accountingApi.createIncome(form)
    },
    onSuccess: () => { toast.success('Income submitted for finance approval'); setIncomeOpen(false); setIncomeForm({ income_category_id: '', description: '', amount: '', income_date: new Date().toISOString().slice(0, 10) }); setIncomeReceipt(null); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record income'),
  })

  const decideIncome = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: 'approved' | 'rejected' }) => accountingApi.decideIncome(id, decision),
    onSuccess: (_d, vars) => { toast.success(vars.decision === 'approved' ? 'Income approved and posted' : 'Income rejected'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not decide income'),
  })

  const createExpense = useMutation({
    mutationFn: () => {
      const input = { description: expenseForm.description, amount: Number(expenseForm.amount), category: expenseForm.category || undefined, date: expenseForm.date }
      if (!expenseReceipt) return expensesApi.create(input)
      const form = new FormData()
      Object.entries(input).forEach(([k, v]) => { if (v !== undefined && v !== '') form.append(k, String(v)) })
      form.append('receipt', expenseReceipt)
      return expensesApi.create(form)
    },
    onSuccess: () => { toast.success('Expense submitted'); setExpenseOpen(false); setExpenseForm({ description: '', amount: '', category: '', date: new Date().toISOString().slice(0, 10) }); setExpenseReceipt(null); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record expense'),
  })

  const decideExpense = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: 'approved' | 'rejected' }) => expensesApi.decide(id, decision),
    onSuccess: (_d, vars) => { toast.success(vars.decision === 'approved' ? 'Expense approved' : 'Expense rejected'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not decide expense'),
  })

  const createSalary = useMutation({
    mutationFn: () => accountingApi.createSalary({ staff_id: Number(salaryForm.staff_id), salary_month: salaryForm.salary_month }),
    onSuccess: () => { toast.success('Salary submitted for finance approval'); setSalaryOpen(false); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create salary expense'),
  })

  const fundPetty = useMutation({
    mutationFn: () => pettyCashApi.topUp(Number(activePettyId), { amount: Number(pettyFundForm.amount), date: pettyFundForm.date, description: pettyFundForm.description || undefined }),
    onSuccess: () => { toast.success('Petty cash funded'); setPettyFundOpen(false); setPettyFundForm({ amount: '', date: new Date().toISOString().slice(0, 10), description: '' }); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not fund petty cash'),
  })

  const withdrawPetty = useMutation({
    mutationFn: () => pettyCashApi.disburse(Number(activePettyId), { amount: Number(pettyWithdrawForm.amount), date: pettyWithdrawForm.date, category: pettyWithdrawForm.category || undefined, payee: pettyWithdrawForm.payee || undefined, description: pettyWithdrawForm.description || undefined }),
    onSuccess: () => { toast.success('Petty cash withdrawal recorded'); setPettyWithdrawOpen(false); setPettyWithdrawForm({ amount: '', date: new Date().toISOString().slice(0, 10), category: '', payee: '', description: '' }); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record withdrawal'),
  })

  const createPettyAccount = useMutation({
    mutationFn: () => pettyCashApi.createAccount({
      code: pettyAccountForm.code.trim(),
      name: pettyAccountForm.name.trim(),
      opening_balance: pettyAccountForm.opening_balance ? Number(pettyAccountForm.opening_balance) : undefined,
      float_limit: pettyAccountForm.float_limit ? Number(pettyAccountForm.float_limit) : undefined,
      custodian_id: pettyAccountForm.custodian_id ? Number(pettyAccountForm.custodian_id) : undefined,
    }),
    onSuccess: (res) => {
      toast.success('Petty cash account created')
      setPettyAccountOpen(false)
      setPettyAccountForm({ code: '', name: '', opening_balance: '', float_limit: '', custodian_id: '' })
      const id = (res as { data?: { id?: number } })?.data?.id
      if (id) setPettyAccountId(String(id))
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create petty cash account'),
  })

  const summary = summaryQuery.data?.data
  const incomes = incomesQuery.data?.data ?? []
  const deposits = depositsQuery.data?.data ?? []
  const sales = salesQuery.data?.data ?? []
  const expenses = expensesQuery.data?.data ?? []
  const expenseApprovals = approvalsQuery.data?.data ?? []
  const ledger = ledgerQuery.data?.data ?? []
  const salaryRegister = salariesQuery.data?.data
  const pettyTx = pettyTxQuery.data?.data ?? []

  const salesPaymentRows = useMemo(() => sales.map((s: SaleListItem) => ({
    id: `sale-${s.id}`,
    date: s.created_at,
    title: s.reference,
    subtitle: `${s.customer_name ?? 'Walk-in'} · ${s.payment_methods?.join(', ') || s.payment_status}`,
    amount: Number(s.paid_amount || s.total || 0),
    status: s.payment_status || s.status,
    kind: 'Sales Payment',
  })), [sales])

  const depositRows = useMemo(() => deposits.map((d: CustomerDeposit) => ({
    id: `dep-${d.id}`,
    date: d.created_at ?? null,
    title: d.reference,
    subtitle: `${d.customer_name ?? 'Customer'} · ${d.method ?? 'deposit'}`,
    amount: Number(d.amount ?? 0),
    status: d.status,
    kind: 'Customer Deposit',
  })), [deposits])

  const manualIncomeRows = useMemo(() => incomes.map((i: Income) => ({
    id: `inc-${i.id}`,
    date: i.income_date || i.created_at || null,
    title: i.reference,
    subtitle: `${i.description} · ${i.category ?? i.source}`,
    amount: Number(i.amount ?? 0),
    status: i.status,
    kind: i.source === 'sale' || i.source === 'sales' ? 'Sales Payment' : 'Manual Income',
    raw: i,
  })), [incomes])

  const filteredIncomeRows = useMemo(() => {
    const rows = [
      ...manualIncomeRows,
      ...depositRows.filter(() => incomeFilter === 'all' || incomeFilter === 'customer_deposits'),
    ]
    return rows.filter((r) => {
      if (incomeFilter === 'all') return true
      if (incomeFilter === 'customer_deposits') return r.kind === 'Customer Deposit'
      if (incomeFilter === 'sales_payments') return r.kind === 'Sales Payment'
      if (incomeFilter === 'manual_income') return r.kind === 'Manual Income'
      return true
    })
  }, [manualIncomeRows, depositRows, incomeFilter])

  const customerDebitRows = useMemo(() => {
    return ledger
      .filter((e: AccountingEntry) => e.direction === 'debit' && /refund|charge|customer/i.test(`${e.source_type} ${e.category ?? ''} ${e.reference}`))
      .map((e) => ({ id: `cd-${e.id}`, date: e.entry_date, title: e.reference, subtitle: `${e.category ?? e.account_type} · ${e.source_type}`, amount: Number(e.amount ?? 0), status: 'posted', kind: 'Customer Debit (Refund/Charge)' as const }))
  }, [ledger])

  const supplierPoRows = useMemo(() => {
    return ledger
      .filter((e: AccountingEntry) => e.direction === 'debit' && /supplier|purchase|po/i.test(`${e.source_type} ${e.category ?? ''} ${e.reference}`))
      .map((e) => ({ id: `sp-${e.id}`, date: e.entry_date, title: e.reference, subtitle: `${e.category ?? e.account_type} · ${e.source_type}`, amount: Number(e.amount ?? 0), status: 'posted', kind: 'Supplier PO Payment' as const }))
  }, [ledger])

  const expenseEntryRows = useMemo(() => expenses.map((e: Expense) => ({
    id: `exp-${e.id}`,
    date: e.created_at,
    title: e.reference,
    subtitle: `${e.description}${e.category ? ` · ${e.category}` : ''}`,
    amount: Number(e.amount ?? 0),
    status: e.status,
    kind: 'Expense Entry' as const,
    raw: e,
  })), [expenses])

  const salaryRows = useMemo(() => (salaryRegister?.staff ?? []).map((s) => ({
    id: `sal-${s.staff_id}`,
    date: salaryRegister?.month ?? null,
    title: s.name,
    subtitle: `${s.email} · ${salaryRegister?.month ?? ''}`,
    amount: Number(s.monthly_salary ?? 0),
    status: s.status,
    kind: 'Salary' as const,
  })), [salaryRegister])

  const filteredExpenseRows = useMemo(() => {
    const all = [...expenseEntryRows, ...salaryRows, ...supplierPoRows, ...customerDebitRows]
    return all.filter((r) => {
      if (expenseFilter === 'all') return true
      if (expenseFilter === 'expense_entries') return r.kind === 'Expense Entry'
      if (expenseFilter === 'salary') return r.kind === 'Salary'
      if (expenseFilter === 'supplier_po') return r.kind === 'Supplier PO Payment'
      if (expenseFilter === 'customer_debit') return r.kind === 'Customer Debit (Refund/Charge)'
      return true
    })
  }, [expenseEntryRows, salaryRows, supplierPoRows, customerDebitRows, expenseFilter])

  const pettyCategories = useMemo(() => {
    const values = new Set<string>()
    pettyTx.forEach((t) => { if (t.category) values.add(t.category) })
    return Array.from(values).sort()
  }, [pettyTx])

  const filteredPettyTx = useMemo(() => {
    return pettyTx.filter((t) => {
      if (pettyCategory === 'all') return true
      if (pettyCategory === 'topup' || pettyCategory === 'disbursement') return t.type === pettyCategory
      return (t.category ?? '') === pettyCategory
    })
  }, [pettyTx, pettyCategory])

  const exportConfig = useMemo<ActivityExportConfig>(() => {
    const stamp = new Date().toISOString().slice(0, 10)
    const common = {
      title: 'Mini-Accounting',
      filename: `mini-accounting-${activeTab}-${stamp}`,
      filters: [{ label: 'Tab', value: activeTab.replace('-', ' ') }],
      stats: [
        { label: 'Income', value: money(summary?.income) },
        { label: 'Expenses', value: money(summary?.expense) },
        { label: 'Net Balance', value: money(summary?.net_profit) },
      ],
    }
    if (activeTab === 'income') {
      return {
        ...common,
        title: 'Mini-Accounting - Income',
        filters: [...common.filters, { label: 'Source', value: incomeFilter }],
        sections: [{ title: 'Income', headers: ['Date', 'Type', 'Reference', 'Details', 'Amount', 'Status'], rows: filteredIncomeRows.map((r) => [r.date ? formatDateTime(r.date) : '-', r.kind, r.title, r.subtitle, money(r.amount), String(r.status)]) }],
      }
    }
    if (activeTab === 'expenses') {
      return {
        ...common,
        title: 'Mini-Accounting - Expenses',
        filters: [...common.filters, { label: 'Type', value: expenseFilter }],
        sections: [{ title: 'Expenses', headers: ['Date', 'Type', 'Reference', 'Details', 'Amount', 'Status'], rows: filteredExpenseRows.map((r) => [r.date ? formatDateTime(r.date) : '-', r.kind, r.title, r.subtitle, money(r.amount), String(r.status)]) }],
      }
    }
    if (activeTab === 'ledger') {
      return {
        ...common,
        title: 'Mini-Accounting - Ledger',
        sections: [{ title: 'Ledger', headers: ['Date', 'Reference', 'Account/Category', 'Source', 'Debit', 'Credit', 'By'], rows: ledger.map((e) => [formatDate(e.entry_date), e.reference, `${e.account_type}${e.category ? ` / ${e.category}` : ''}`, e.source_type, e.direction === 'debit' ? money(e.amount) : '-', e.direction === 'credit' ? money(e.amount) : '-', e.created_by_name ?? 'System']) }],
      }
    }
    return {
      ...common,
      title: 'Mini-Accounting - Petty Cash',
      filters: [...common.filters, { label: 'Account', value: pettyAccounts.find((a) => String(a.id) === activePettyId)?.name ?? 'All' }, { label: 'Type', value: pettyCategory }],
      sections: [{ title: 'Petty Cash', headers: ['Date', 'Reference', 'Type', 'Category', 'Details', 'Amount', 'Balance'], rows: filteredPettyTx.map((t) => [formatDateTime(t.date || t.created_at || ''), t.reference, t.type === 'topup' ? 'Funding' : 'Withdraw', t.category ?? '-', t.description || t.payee || '-', `${t.type === 'topup' ? '+' : '-'}${money(t.amount)}`, money(t.balance ?? 0)]) }],
    }
  }, [activeTab, summary?.income, summary?.expense, summary?.net_profit, incomeFilter, expenseFilter, filteredIncomeRows, filteredExpenseRows, ledger, pettyCategory, pettyAccounts, activePettyId, filteredPettyTx])

  async function exportImage() {
    const lines = [
      'Mini-Accounting',
      exportConfig.title,
      `Generated ${formatDateTime(new Date().toISOString())}`,
      `Income: ${money(summary?.income)}   Expenses: ${money(summary?.expense)}   Net Balance: ${money(summary?.net_profit)}`,
      '',
      ...exportConfig.sections.flatMap((s) => [s.title, s.headers.join(' | '), ...s.rows.slice(0, 60).map((r) => r.join(' | ')), '']),
    ]
    const fontSize = 12
    const lineHeight = 18
    const width = 1200
    const height = 70 + lines.length * lineHeight
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#ffffff"/>${lines.map((line, i) => `<text x="28" y="${42 + i * lineHeight}" font-family="Consolas, 'Courier New', monospace" font-size="${fontSize}" fill="#111">${esc(line.slice(0, 180))}</text>`).join('')}</svg>`
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
    try {
      const image = new Image()
      await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Could not render image')); image.src = url })
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas unavailable')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(image, 0, 0)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('Could not encode image')
      triggerDownload(blob, `${exportConfig.filename}.png`)
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  if (!canView) {
    return <EmptyState title="Access restricted" description="You need accounting access to view this page." />
  }

  return (
    <div className="animate-fade-in space-y-5">
      <div className="relative overflow-hidden rounded-3xl border border-border/70 bg-gradient-to-br from-surface-elevated via-background to-surface-sunken/40 p-5 shadow-[0_20px_60px_-35px_rgba(0,0,0,0.45)] sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-10 left-1/3 h-32 w-32 rounded-full bg-success/10 blur-3xl" />
        <div className="relative">
          <PageHeader
            title="Mini-Accounting"
            description="A premium control center for income, expenses, net balance, ledger, and petty cash."
            className="mb-0"
          >
            <Button size="sm" variant="outline" onClick={() => printActivityReport(exportConfig)}>Print</Button>
            <Button size="sm" variant="outline" onClick={() => exportActivityPdf(exportConfig)}>PDF</Button>
            <Button size="sm" variant="outline" onClick={() => { void exportImage().catch((err) => toast.error(err instanceof Error ? err.message : 'Could not export image')) }}>Image</Button>
          </PageHeader>
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Income" value={money(summary?.income)} tone="text-success" icon={<ArrowUpRight className="h-4 w-4" />} hint="Posted income" glow="from-success/20" />
            <Kpi label="Expenses" value={money(summary?.expense)} tone="text-destructive" icon={<ArrowDownRight className="h-4 w-4" />} hint="Posted expenses" glow="from-destructive/20" />
            <Kpi label="Net Balance" value={money(summary?.net_profit)} tone="text-primary" icon={<Scale className="h-4 w-4" />} hint={`Margin ${formatNumber(summary?.margin_pct ?? 0)}%`} glow="from-primary/20" />
            <Kpi label="Petty Cash" value={money(pettyAccounts.find((a) => String(a.id) === activePettyId)?.balance ?? pettyAccounts[0]?.balance ?? 0)} tone="text-warning" icon={<Wallet className="h-4 w-4" />} hint={pettyAccounts.find((a) => String(a.id) === activePettyId)?.name ?? 'Active account'} glow="from-warning/20" />
          </div>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)} className="space-y-4">
        <div className="rounded-2xl border border-border/70 bg-surface-elevated/80 p-2 shadow-sm backdrop-blur">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 bg-transparent p-0">
            <TabsTrigger value="income" className="rounded-xl px-4 py-2.5 data-[state=active]:shadow-sm">Income</TabsTrigger>
            <TabsTrigger value="expenses" className="rounded-xl px-4 py-2.5 data-[state=active]:shadow-sm">Expenses</TabsTrigger>
            <TabsTrigger value="ledger" className="rounded-xl px-4 py-2.5 data-[state=active]:shadow-sm">Ledger</TabsTrigger>
            <TabsTrigger value="petty-cash" className="rounded-xl px-4 py-2.5 data-[state=active]:shadow-sm">Petty Cash</TabsTrigger>
          </TabsList>
        </div>
        {/* TABS CONTENT BELOW */}
        <TabsContent value="income" className="space-y-4">
          <Card className="border-border/70 bg-gradient-to-b from-surface-elevated to-background shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
            <CardContent className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <select value={incomeFilter} onChange={(e) => setIncomeFilter(e.target.value as IncomeFilter)} className="h-9 rounded-xl border border-input-border bg-surface-elevated px-3 text-sm text-foreground" aria-label="Income source">
                  <option value="all">All income</option>
                  <option value="sales_payments">Sales Payments</option>
                  <option value="customer_deposits">Customer Deposits</option>
                  <option value="manual_income">Manual Income</option>
                </select>
                <div className="flex flex-wrap items-center gap-2">
                  {canCreateIncome && <Button size="sm" onClick={() => setIncomeOpen(true)}><Plus className="h-4 w-4" /> Manual Income</Button>}
                  <ViewSwitch value={incomeView} onChange={setIncomeView} />
                </div>
              </div>
            </CardContent>
          </Card>

          {(incomesQuery.isLoading || depositsQuery.isLoading) && <LoadingState rows={6} />}
          {(incomesQuery.isError || depositsQuery.isError) && <ErrorState error={incomesQuery.error ?? depositsQuery.error} onRetry={() => { void incomesQuery.refetch(); void depositsQuery.refetch(); void salesQuery.refetch() }} />}

          {!incomesQuery.isLoading && !depositsQuery.isLoading && filteredIncomeRows.length === 0 && (
            <EmptyState title="No income records" description="Sales payments, customer deposits, and manual income entries will appear here." icon={<CircleDollarSign className="h-6 w-6" />} />
          )}

          {!incomesQuery.isLoading && !depositsQuery.isLoading && filteredIncomeRows.length > 0 && incomeView === 'cards' && (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {filteredIncomeRows.map((row) => (
                <div key={row.id} className="group rounded-2xl border border-border/70 bg-gradient-to-b from-card to-surface-elevated/40 p-4 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/20 hover:shadow-[0_20px_40px_-28px_rgba(0,0,0,0.55)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><Badge variant={row.kind === 'Customer Deposit' ? 'secondary' : row.kind === 'Sales Payment' ? 'success' : 'default'}>{row.kind}</Badge><StatusBadge status={row.status} /></div>
                      <p className="mt-2 truncate text-sm font-semibold text-foreground">{row.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{row.subtitle}</p>
                    </div>
                    <p className="font-mono text-sm font-bold text-success">{money(row.amount)}</p>
                  </div>
                  <p className="mt-3 text-[11px] text-muted-foreground">{row.date ? formatDateTime(row.date) : '—'}</p>
                  {'raw' in row && row.raw && (row.raw as Income).status === 'pending' && canCreateIncome ? (
                    <div className="mt-3 flex gap-2 border-t border-border/60 pt-3">
                      <Button size="sm" variant="outline" loading={decideIncome.isPending} onClick={() => decideIncome.mutate({ id: (row.raw as Income).id, decision: 'approved' })}>Approve</Button>
                      <Button size="sm" variant="ghost" className="text-destructive" loading={decideIncome.isPending} onClick={() => decideIncome.mutate({ id: (row.raw as Income).id, decision: 'rejected' })}>Reject</Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {!incomesQuery.isLoading && !depositsQuery.isLoading && filteredIncomeRows.length > 0 && incomeView === 'table' && (
            <div className="overflow-x-auto rounded-2xl border border-border/70 bg-card/90 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="bg-surface-sunken/70 backdrop-blur"><tr className="border-b border-border/70 text-left">
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Date</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Type</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Reference</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Details</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Amount</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Status</th>
                  <th className="px-3 py-3 text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Action</th>
                </tr></thead>
                <tbody>
                  {filteredIncomeRows.map((row) => (
                    <tr key={row.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-3 py-3 text-xs text-muted-foreground">{row.date ? formatDateTime(row.date) : '—'}</td>
                      <td className="px-3 py-3"><Badge variant={row.kind === 'Customer Deposit' ? 'secondary' : row.kind === 'Sales Payment' ? 'success' : 'default'}>{row.kind}</Badge></td>
                      <td className="px-3 py-3 font-mono text-xs font-semibold">{row.title}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{row.subtitle}</td>
                      <td className="px-3 py-3 font-mono text-xs font-semibold text-success">{money(row.amount)}</td>
                      <td className="px-3 py-3"><StatusBadge status={row.status} /></td>
                      <td className="px-3 py-3 text-right">
                        {'raw' in row && row.raw && (row.raw as Income).status === 'pending' && canCreateIncome ? (
                          <div className="flex justify-end gap-2">
                            <Button size="sm" variant="ghost" loading={decideIncome.isPending} onClick={() => decideIncome.mutate({ id: (row.raw as Income).id, decision: 'approved' })}>Approve</Button>
                            <Button size="sm" variant="ghost" className="text-destructive" loading={decideIncome.isPending} onClick={() => decideIncome.mutate({ id: (row.raw as Income).id, decision: 'rejected' })}>Reject</Button>
                          </div>
                        ) : <span className="text-xs text-muted-foreground">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Sales Payments (Recent)</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {salesQuery.isLoading && <LoadingState rows={3} />}
                {!salesQuery.isLoading && salesPaymentRows.length === 0 && <p className="text-sm text-muted-foreground">No sales payments found.</p>}
                {salesPaymentRows.slice(0, 6).map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/60 px-3 py-2">
                    <div className="min-w-0"><p className="truncate text-xs font-medium text-foreground">{r.title}</p><p className="truncate text-[11px] text-muted-foreground">{r.subtitle}</p></div>
                    <p className="font-mono text-xs font-semibold text-success">{money(r.amount)}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Customer Deposits</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {depositsQuery.isLoading && <LoadingState rows={3} />}
                {!depositsQuery.isLoading && depositRows.length === 0 && <p className="text-sm text-muted-foreground">No customer deposits found.</p>}
                {depositRows.slice(0, 6).map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/60 px-3 py-2">
                    <div className="min-w-0"><p className="truncate text-xs font-medium text-foreground">{r.title}</p><p className="truncate text-[11px] text-muted-foreground">{r.subtitle}</p></div>
                    <p className="font-mono text-xs font-semibold text-success">{money(r.amount)}</p>
                  </div>
                ))}
                <Pagination page={depositsQuery.data?.meta?.current_page ?? depositPage} lastPage={depositsQuery.data?.meta?.last_page ?? 1} total={depositsQuery.data?.meta?.total} totalLabel="deposits" isFetching={depositsQuery.isFetching} onPageChange={setDepositPage} />
              </CardContent>
            </Card>
          </div>
        </TabsContent>
        <TabsContent value="expenses" className="space-y-4">
          <Card className="border-border/70 bg-gradient-to-b from-surface-elevated to-background shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
            <CardContent className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <select value={expenseFilter} onChange={(e) => setExpenseFilter(e.target.value as ExpenseFilter)} className="h-9 rounded-xl border border-input-border bg-surface-elevated px-3 text-sm text-foreground" aria-label="Expense type">
                  <option value="all">All expenses</option>
                  <option value="expense_entries">Expense Entries</option>
                  <option value="salary">Salary</option>
                  <option value="supplier_po">Supplier PO Payments</option>
                  <option value="customer_debit">Customer Debit (Refund/Charge)</option>
                </select>
                <div className="flex flex-wrap items-center gap-2">
                  {canCreateExpense && <Button size="sm" onClick={() => setExpenseOpen(true)}><Plus className="h-4 w-4" /> New Expense</Button>}
                  {canManageSalary && <Button size="sm" variant="outline" onClick={() => setSalaryOpen(true)}><Wallet className="h-4 w-4" /> Record Salary</Button>}
                  <ViewSwitch value={expenseView} onChange={setExpenseView} />
                </div>
              </div>
            </CardContent>
          </Card>

          {canApproveExpense && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Pending Expense Approvals</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {approvalsQuery.isLoading && <LoadingState rows={2} />}
                {!approvalsQuery.isLoading && expenseApprovals.length === 0 && <p className="text-sm text-muted-foreground">No pending expense approvals.</p>}
                {expenseApprovals.map((e) => (
                  <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-foreground">{e.reference} · {e.description}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{e.category ?? 'Expense'} · {e.submitted_by} · {formatDateTime(e.created_at)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <p className="font-mono text-xs font-semibold text-destructive">{money(e.amount)}</p>
                      <Button size="sm" variant="outline" loading={decideExpense.isPending} onClick={() => decideExpense.mutate({ id: e.id, decision: 'approved' })}>Approve</Button>
                      <Button size="sm" variant="ghost" className="text-destructive" loading={decideExpense.isPending} onClick={() => decideExpense.mutate({ id: e.id, decision: 'rejected' })}>Reject</Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {(expensesQuery.isLoading || ledgerQuery.isLoading || salariesQuery.isLoading) && <LoadingState rows={6} />}
          {!expensesQuery.isLoading && !ledgerQuery.isLoading && !salariesQuery.isLoading && filteredExpenseRows.length === 0 && (
            <EmptyState title="No expense records" description="Expense entries, salaries, supplier PO payments, and customer debits will appear here." icon={<ArrowDownLeft className="h-6 w-6" />} />
          )}

          {!expensesQuery.isLoading && !ledgerQuery.isLoading && !salariesQuery.isLoading && filteredExpenseRows.length > 0 && expenseView === 'cards' && (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {filteredExpenseRows.map((row) => (
                <div key={row.id} className="group rounded-2xl border border-border/70 bg-gradient-to-b from-card to-surface-elevated/40 p-4 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/20 hover:shadow-[0_20px_40px_-28px_rgba(0,0,0,0.55)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><Badge variant={row.kind === 'Salary' ? 'warning' : row.kind === 'Supplier PO Payment' ? 'secondary' : row.kind === 'Customer Debit (Refund/Charge)' ? 'outline' : 'destructive'}>{row.kind}</Badge><StatusBadge status={row.status} /></div>
                      <p className="mt-2 truncate text-sm font-semibold text-foreground">{row.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{row.subtitle}</p>
                    </div>
                    <p className="font-mono text-sm font-bold text-destructive">{money(row.amount)}</p>
                  </div>
                  <p className="mt-3 text-[11px] text-muted-foreground">{row.date ? formatDateTime(row.date) : '—'}</p>
                </div>
              ))}
            </div>
          )}

          {!expensesQuery.isLoading && !ledgerQuery.isLoading && !salariesQuery.isLoading && filteredExpenseRows.length > 0 && expenseView === 'table' && (
            <div className="overflow-x-auto rounded-2xl border border-border/70 bg-card/90 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="bg-surface-sunken/70 backdrop-blur"><tr className="border-b border-border/70 text-left">
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Date</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Type</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Reference</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Details</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Amount</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Status</th>
                </tr></thead>
                <tbody>
                  {filteredExpenseRows.map((row) => (
                    <tr key={row.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-3 py-3 text-xs text-muted-foreground">{row.date ? formatDateTime(row.date) : '—'}</td>
                      <td className="px-3 py-3"><Badge variant={row.kind === 'Salary' ? 'warning' : row.kind === 'Supplier PO Payment' ? 'secondary' : row.kind === 'Customer Debit (Refund/Charge)' ? 'outline' : 'destructive'}>{row.kind}</Badge></td>
                      <td className="px-3 py-3 font-mono text-xs font-semibold">{row.title}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{row.subtitle}</td>
                      <td className="px-3 py-3 font-mono text-xs font-semibold text-destructive">{money(row.amount)}</td>
                      <td className="px-3 py-3"><StatusBadge status={row.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Pagination page={expensesQuery.data?.meta?.current_page ?? expensePage} lastPage={expensesQuery.data?.meta?.last_page ?? 1} total={expensesQuery.data?.meta?.total} totalLabel="expense entries" isFetching={expensesQuery.isFetching} onPageChange={setExpensePage} />
        </TabsContent>
        <TabsContent value="ledger" className="space-y-4">
          <Card>
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Debit / Credit Balance Sheet</p>
                <p className="text-xs text-muted-foreground">Posted accounting entries (ledger). Credits increase income; debits record expenses/outflows.</p>
              </div>
              <ViewSwitch value={ledgerView} onChange={setLedgerView} />
            </CardContent>
          </Card>

          {ledgerQuery.isLoading && <LoadingState rows={8} />}
          {ledgerQuery.isError && <ErrorState error={ledgerQuery.error} onRetry={() => void ledgerQuery.refetch()} />}
          {!ledgerQuery.isLoading && !ledgerQuery.isError && ledger.length === 0 && (
            <EmptyState title="No ledger entries" description="Posted income and expense entries will appear in the ledger." icon={<BookOpen className="h-6 w-6" />} />
          )}

          {!ledgerQuery.isLoading && !ledgerQuery.isError && ledger.length > 0 && ledgerView === 'cards' && (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {ledger.map((e) => (
                <div key={e.id} className="group rounded-2xl border border-border/70 bg-gradient-to-b from-card to-surface-elevated/40 p-4 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/20 hover:shadow-[0_20px_40px_-28px_rgba(0,0,0,0.55)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><Badge variant={e.direction === 'credit' ? 'success' : 'destructive'}>{e.direction}</Badge><Badge variant="outline">{e.account_type}</Badge></div>
                      <p className="mt-2 truncate text-sm font-semibold text-foreground">{e.reference}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{e.category ?? e.source_type}</p>
                    </div>
                    <p className={cn('font-mono text-sm font-bold', e.direction === 'credit' ? 'text-success' : 'text-destructive')}>{money(e.amount)}</p>
                  </div>
                  <p className="mt-3 text-[11px] text-muted-foreground">{formatDate(e.entry_date)} · {e.created_by_name ?? 'System'}</p>
                </div>
              ))}
            </div>
          )}

          {!ledgerQuery.isLoading && !ledgerQuery.isError && ledger.length > 0 && ledgerView === 'table' && (
            <div className="overflow-x-auto rounded-2xl border border-border/70 bg-card/90 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="bg-surface-sunken/70 backdrop-blur"><tr className="border-b border-border/70 text-left">
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Date</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Reference</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Account / Category</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Source</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Debit</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Credit</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">By</th>
                </tr></thead>
                <tbody>
                  {ledger.map((e) => (
                    <tr key={e.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-3 py-3 text-xs text-muted-foreground">{formatDate(e.entry_date)}</td>
                      <td className="px-3 py-3 font-mono text-xs font-semibold">{e.reference}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{e.account_type}{e.category ? ` · ${e.category}` : ''}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{e.source_type}</td>
                      <td className="px-3 py-3 font-mono text-xs font-semibold text-destructive">{e.direction === 'debit' ? money(e.amount) : '—'}</td>
                      <td className="px-3 py-3 font-mono text-xs font-semibold text-success">{e.direction === 'credit' ? money(e.amount) : '—'}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{e.created_by_name ?? 'System'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Pagination page={ledgerQuery.data?.meta?.current_page ?? ledgerPage} lastPage={ledgerQuery.data?.meta?.last_page ?? 1} total={ledgerQuery.data?.meta?.total} totalLabel="entries" isFetching={ledgerQuery.isFetching} onPageChange={setLedgerPage} />
        </TabsContent>

        <TabsContent value="petty-cash" className="space-y-4">
          <Card className="border-border/70 bg-gradient-to-b from-surface-elevated to-background shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
            <CardContent className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select value={activePettyId} onChange={(e) => { setPettyAccountId(e.target.value); setPettyPage(1) }} className="h-9 min-w-[180px] rounded-xl border border-input-border bg-surface-elevated px-3 text-sm text-foreground" aria-label="Petty cash account">
                    {pettyAccounts.length === 0 && <option value="">No petty cash account</option>}
                    {pettyAccounts.map((a) => <option key={a.id} value={String(a.id)}>{a.name} ({a.code})</option>)}
                  </select>
                  <select value={pettyCategory} onChange={(e) => { setPettyCategory(e.target.value); setPettyPage(1) }} className="h-9 rounded-xl border border-input-border bg-surface-elevated px-3 text-sm text-foreground" aria-label="Category or type">
                    <option value="all">All types</option>
                    <option value="topup">Funding</option>
                    <option value="disbursement">Withdrawals</option>
                    {pettyCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <Button type="button" size="sm" variant="ghost" className="h-9 px-3 text-xs" onClick={() => setShowPettyDates((v) => !v)}>
                    {showPettyDates ? 'Hide dates' : 'Date filter'}
                  </Button>
                  {(pettyFrom || pettyTo) && (
                    <Button type="button" size="sm" variant="ghost" className="h-9 px-3 text-xs text-muted-foreground" onClick={() => { setPettyFrom(''); setPettyTo(''); setPettyPage(1) }}>Clear dates</Button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => setPettyAccountOpen(true)}><Plus className="h-4 w-4" /> New Account</Button>
                  <Button size="sm" variant="outline" onClick={() => setPettyFundOpen(true)} disabled={!activePettyId}><HandCoins className="h-4 w-4" /> Fund</Button>
                  <Button size="sm" variant="outline" onClick={() => setPettyWithdrawOpen(true)} disabled={!activePettyId}><Banknote className="h-4 w-4" /> Withdraw</Button>
                  <ViewSwitch value={pettyView} onChange={setPettyView} />
                </div>
              </div>
              {showPettyDates && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                  <span className="text-[11px] text-muted-foreground">Date range</span>
                  <Input type="date" value={pettyFrom} onChange={(e) => { setPettyFrom(e.target.value); setPettyPage(1) }} className="h-9 w-[150px]" aria-label="From date" />
                  <span className="text-xs text-muted-foreground">to</span>
                  <Input type="date" value={pettyTo} onChange={(e) => { setPettyTo(e.target.value); setPettyPage(1) }} className="h-9 w-[150px]" aria-label="To date" />
                </div>
              )}
            </CardContent>
          </Card>

          {pettyTxQuery.isLoading && <LoadingState rows={6} />}
          {pettyTxQuery.isError && <ErrorState error={pettyTxQuery.error} onRetry={() => void pettyTxQuery.refetch()} />}
          {!pettyTxQuery.isLoading && !pettyTxQuery.isError && filteredPettyTx.length === 0 && (
            <EmptyState title="No petty cash transactions" description="Funding and withdrawals will appear here." icon={<Wallet className="h-6 w-6" />} />
          )}

          {!pettyTxQuery.isLoading && !pettyTxQuery.isError && filteredPettyTx.length > 0 && pettyView === 'cards' && (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {filteredPettyTx.map((t) => (
                <div key={t.id} className="group rounded-2xl border border-border/70 bg-gradient-to-b from-card to-surface-elevated/40 p-4 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/20 hover:shadow-[0_20px_40px_-28px_rgba(0,0,0,0.55)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><Badge variant={t.type === 'topup' ? 'success' : 'warning'}>{t.type === 'topup' ? 'Funding' : 'Withdraw'}</Badge>{t.category ? <Badge variant="outline">{t.category}</Badge> : null}</div>
                      <p className="mt-2 truncate text-sm font-semibold text-foreground">{t.reference}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{t.description || t.payee || 'Petty cash transaction'}</p>
                    </div>
                    <p className={cn('font-mono text-sm font-bold', t.type === 'topup' ? 'text-success' : 'text-destructive')}>{t.type === 'topup' ? '+' : '-'}{money(t.amount)}</p>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground"><span>{formatDateTime(t.date || t.created_at || '')}</span><span>Bal: {money(t.balance ?? 0)}</span></div>
                </div>
              ))}
            </div>
          )}

          {!pettyTxQuery.isLoading && !pettyTxQuery.isError && filteredPettyTx.length > 0 && pettyView === 'table' && (
            <div className="overflow-x-auto rounded-2xl border border-border/70 bg-card/90 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="bg-surface-sunken/70 backdrop-blur"><tr className="border-b border-border/70 text-left">
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Date</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Reference</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Type</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Category</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Details</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Amount</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Balance</th>
                </tr></thead>
                <tbody>
                  {filteredPettyTx.map((t) => (
                    <tr key={t.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-3 py-3 text-xs text-muted-foreground">{formatDateTime(t.date || t.created_at || '')}</td>
                      <td className="px-3 py-3 font-mono text-xs font-semibold">{t.reference}</td>
                      <td className="px-3 py-3"><Badge variant={t.type === 'topup' ? 'success' : 'warning'}>{t.type === 'topup' ? 'Funding' : 'Withdraw'}</Badge></td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{t.category ?? '—'}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{t.description || t.payee || '—'}</td>
                      <td className={cn('px-3 py-3 font-mono text-xs font-semibold', t.type === 'topup' ? 'text-success' : 'text-destructive')}>{t.type === 'topup' ? '+' : '-'}{money(t.amount)}</td>
                      <td className="px-3 py-3 font-mono text-xs">{money(t.balance ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Pagination page={pettyTxQuery.data?.meta?.current_page ?? pettyPage} lastPage={pettyTxQuery.data?.meta?.last_page ?? 1} total={pettyTxQuery.data?.meta?.total} totalLabel="transactions" isFetching={pettyTxQuery.isFetching} onPageChange={setPettyPage} />
        </TabsContent>
      </Tabs>

      {/* Manual income dialog */}
      <Dialog open={incomeOpen} onOpenChange={setIncomeOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Record Manual Income</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1"><Label>Category</Label>
              <Select value={incomeForm.income_category_id} onValueChange={(v) => setIncomeForm((p) => ({ ...p, income_category_id: v }))}>
                <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                <SelectContent>{(categoriesQuery.data?.data ?? []).map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid gap-1"><Label>Description</Label><Input value={incomeForm.description} onChange={(e) => setIncomeForm((p) => ({ ...p, description: e.target.value }))} placeholder="Income description" /></div>
            <div className="grid gap-1"><Label>Amount</Label><Input type="number" value={incomeForm.amount} onChange={(e) => setIncomeForm((p) => ({ ...p, amount: e.target.value }))} placeholder="0.00" /></div>
            <div className="grid gap-1"><Label>Date</Label><Input type="date" value={incomeForm.income_date} onChange={(e) => setIncomeForm((p) => ({ ...p, income_date: e.target.value }))} /></div>
            <div className="grid gap-1"><Label>Receipt (optional)</Label><Input type="file" onChange={(e) => setIncomeReceipt(e.target.files?.[0] ?? null)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIncomeOpen(false)}>Cancel</Button>
            <Button loading={createIncome.isPending} onClick={() => createIncome.mutate()} disabled={!incomeForm.income_category_id || !incomeForm.description || !incomeForm.amount}>Submit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Expense dialog */}
      <Dialog open={expenseOpen} onOpenChange={setExpenseOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Record New Expense</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1"><Label>Description</Label><Input value={expenseForm.description} onChange={(e) => setExpenseForm((p) => ({ ...p, description: e.target.value }))} placeholder="Expense description" /></div>
            <div className="grid gap-1"><Label>Amount</Label><Input type="number" value={expenseForm.amount} onChange={(e) => setExpenseForm((p) => ({ ...p, amount: e.target.value }))} placeholder="0.00" /></div>
            <div className="grid gap-1"><Label>Category</Label><Input value={expenseForm.category} onChange={(e) => setExpenseForm((p) => ({ ...p, category: e.target.value }))} placeholder="e.g. Utilities, Rent" list="expense-categories" />
              <datalist id="expense-categories">{(expenseCategoriesQuery.data?.data ?? []).map((c) => <option key={c.id} value={c.name} />)}</datalist>
            </div>
            <div className="grid gap-1"><Label>Date</Label><Input type="date" value={expenseForm.date} onChange={(e) => setExpenseForm((p) => ({ ...p, date: e.target.value }))} /></div>
            <div className="grid gap-1"><Label>Receipt (optional)</Label><Input type="file" onChange={(e) => setExpenseReceipt(e.target.files?.[0] ?? null)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExpenseOpen(false)}>Cancel</Button>
            <Button loading={createExpense.isPending} onClick={() => createExpense.mutate()} disabled={!expenseForm.description || !expenseForm.amount}>Submit Expense</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Salary dialog */}
      <Dialog open={salaryOpen} onOpenChange={setSalaryOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Record Salary Expense</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1"><Label>Staff ID</Label><Input type="number" value={salaryForm.staff_id} onChange={(e) => setSalaryForm((p) => ({ ...p, staff_id: e.target.value }))} placeholder="Staff ID" /></div>
            <div className="grid gap-1"><Label>Salary Month</Label><Input type="date" value={salaryForm.salary_month} onChange={(e) => setSalaryForm((p) => ({ ...p, salary_month: e.target.value }))} /></div>
            <p className="text-[11px] text-muted-foreground">This submits a salary expense for finance approval (uses existing salary workflow).</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSalaryOpen(false)}>Cancel</Button>
            <Button loading={createSalary.isPending} onClick={() => createSalary.mutate()} disabled={!salaryForm.staff_id || !salaryForm.salary_month}>Submit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Petty cash fund */}
      <Dialog open={pettyFundOpen} onOpenChange={setPettyFundOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Fund Petty Cash</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1"><Label>Amount</Label><Input type="number" value={pettyFundForm.amount} onChange={(e) => setPettyFundForm((p) => ({ ...p, amount: e.target.value }))} placeholder="0.00" /></div>
            <div className="grid gap-1"><Label>Date</Label><Input type="date" value={pettyFundForm.date} onChange={(e) => setPettyFundForm((p) => ({ ...p, date: e.target.value }))} /></div>
            <div className="grid gap-1"><Label>Description</Label><Input value={pettyFundForm.description} onChange={(e) => setPettyFundForm((p) => ({ ...p, description: e.target.value }))} placeholder="Funding note" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPettyFundOpen(false)}>Cancel</Button>
            <Button loading={fundPetty.isPending} onClick={() => fundPetty.mutate()} disabled={!activePettyId || !pettyFundForm.amount}>Fund</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Petty cash withdraw */}
      <Dialog open={pettyWithdrawOpen} onOpenChange={setPettyWithdrawOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Withdraw / Disburse Petty Cash</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1"><Label>Amount</Label><Input type="number" value={pettyWithdrawForm.amount} onChange={(e) => setPettyWithdrawForm((p) => ({ ...p, amount: e.target.value }))} placeholder="0.00" /></div>
            <div className="grid gap-1"><Label>Date</Label><Input type="date" value={pettyWithdrawForm.date} onChange={(e) => setPettyWithdrawForm((p) => ({ ...p, date: e.target.value }))} /></div>
            <div className="grid gap-1"><Label>Category</Label><Input value={pettyWithdrawForm.category} onChange={(e) => setPettyWithdrawForm((p) => ({ ...p, category: e.target.value }))} placeholder="Category" /></div>
            <div className="grid gap-1"><Label>Payee</Label><Input value={pettyWithdrawForm.payee} onChange={(e) => setPettyWithdrawForm((p) => ({ ...p, payee: e.target.value }))} placeholder="Payee (optional)" /></div>
            <div className="grid gap-1"><Label>Description</Label><Input value={pettyWithdrawForm.description} onChange={(e) => setPettyWithdrawForm((p) => ({ ...p, description: e.target.value }))} placeholder="Reason" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPettyWithdrawOpen(false)}>Cancel</Button>
            <Button loading={withdrawPetty.isPending} onClick={() => withdrawPetty.mutate()} disabled={!activePettyId || !pettyWithdrawForm.amount}>Withdraw</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Petty cash account */}
      <Dialog open={pettyAccountOpen} onOpenChange={setPettyAccountOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>New Petty Cash Account</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1"><Label>Account code</Label><Input value={pettyAccountForm.code} onChange={(e) => setPettyAccountForm((p) => ({ ...p, code: e.target.value }))} placeholder="e.g. PC-MAIN" /></div>
            <div className="grid gap-1"><Label>Account name</Label><Input value={pettyAccountForm.name} onChange={(e) => setPettyAccountForm((p) => ({ ...p, name: e.target.value }))} placeholder="e.g. Main Petty Cash" /></div>
            <div className="grid gap-1"><Label>Opening balance (optional)</Label><Input type="number" value={pettyAccountForm.opening_balance} onChange={(e) => setPettyAccountForm((p) => ({ ...p, opening_balance: e.target.value }))} placeholder="0.00" /></div>
            <div className="grid gap-1"><Label>Float limit (optional)</Label><Input type="number" value={pettyAccountForm.float_limit} onChange={(e) => setPettyAccountForm((p) => ({ ...p, float_limit: e.target.value }))} placeholder="0.00" /></div>
            <div className="grid gap-1"><Label>Custodian staff ID (optional)</Label><Input type="number" value={pettyAccountForm.custodian_id} onChange={(e) => setPettyAccountForm((p) => ({ ...p, custodian_id: e.target.value }))} placeholder="Staff user ID" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPettyAccountOpen(false)}>Cancel</Button>
            <Button loading={createPettyAccount.isPending} onClick={() => createPettyAccount.mutate()} disabled={!pettyAccountForm.code.trim() || !pettyAccountForm.name.trim()}>Create Account</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
