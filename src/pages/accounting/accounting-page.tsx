import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownRight, ArrowUpRight, Scale, Wallet } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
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
import { accountingApi } from '@/lib/api/endpoints/accounting'
import { expensesApi } from '@/lib/api/endpoints/expenses'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatNumber } from '@/lib/utils'

export function AccountingPage() {
  const { can } = usePermissions()
  const canView = can('accounting.view') || can('income.view')
  const canCreateIncome = can('income.create')
  const canManageSalary = can('salary.manage')
  const queryClient = useQueryClient()

  const [incomeOpen, setIncomeOpen] = useState(false)
  const [salaryOpen, setSalaryOpen] = useState(false)
  const [incomeForm, setIncomeForm] = useState({
    income_category_id: '',
    description: '',
    amount: '',
    income_date: new Date().toISOString().slice(0, 10),
  })
  const [incomeReceipt, setIncomeReceipt] = useState<File | null>(null)
  const [salaryForm, setSalaryForm] = useState({ staff_id: '', salary_month: new Date().toISOString().slice(0, 7) + '-01' })
  const [incomeCategoryName, setIncomeCategoryName] = useState('')
  const [expenseCategoryName, setExpenseCategoryName] = useState('')

  const summaryQuery = useQuery({
    queryKey: ['accounting', 'summary'],
    queryFn: () => accountingApi.summary(),
    enabled: canView,
  })

  const incomesQuery = useQuery({
    queryKey: ['accounting', 'incomes'],
    queryFn: () => accountingApi.incomes({ per_page: 50 }),
    enabled: canView,
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['accounting'] })

  const categoriesQuery = useQuery({
    queryKey: ['accounting', 'income-categories'],
    queryFn: () => accountingApi.incomeCategories(),
    enabled: canCreateIncome,
  })

  const expenseCategoriesQuery = useQuery({
    queryKey: ['expenses', 'categories'],
    queryFn: () => expensesApi.categories(),
    enabled: canCreateIncome,
  })

  const createIncomeCategory = useMutation({
    mutationFn: () => accountingApi.createIncomeCategory({ name: incomeCategoryName.trim() }),
    onSuccess: () => {
      toast.success('Income category created')
      setIncomeCategoryName('')
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create category'),
  })

  const createExpenseCategory = useMutation({
    mutationFn: () => expensesApi.createCategory({ name: expenseCategoryName.trim() }),
    onSuccess: () => {
      toast.success('Expense category created')
      setExpenseCategoryName('')
      void queryClient.invalidateQueries({ queryKey: ['expenses', 'categories'] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create category'),
  })

  const ledgerQuery = useQuery({
    queryKey: ['accounting', 'ledger'],
    queryFn: () => accountingApi.ledger({ per_page: 50 }),
    enabled: canView,
  })

  const salariesQuery = useQuery({
    queryKey: ['accounting', 'salaries'],
    queryFn: () => accountingApi.salaries(),
    enabled: canView,
  })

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
      Object.entries(input).forEach(([key, value]) => form.append(key, String(value)))
      form.append('receipt', incomeReceipt)
      return accountingApi.createIncome(form)
    },
    onSuccess: () => {
      toast.success('Income submitted for finance approval')
      setIncomeOpen(false)
      setIncomeForm({ income_category_id: '', description: '', amount: '', income_date: new Date().toISOString().slice(0, 10) })
      setIncomeReceipt(null)
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record income'),
  })

  const decideIncome = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: 'approved' | 'rejected' }) =>
      accountingApi.decideIncome(id, decision),
    onSuccess: (_data, vars) => {
      toast.success(vars.decision === 'approved' ? 'Income approved and posted' : 'Income rejected')
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not decide income'),
  })

  const createSalary = useMutation({
    mutationFn: () =>
      accountingApi.createSalary({
        staff_id: Number(salaryForm.staff_id),
        salary_month: salaryForm.salary_month,
      }),
    onSuccess: () => {
      toast.success('Salary submitted for finance approval')
      setSalaryOpen(false)
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create salary expense'),
  })

  if (!canView) {
    return <EmptyState title="Access restricted" description="You need accounting access to view this page." />
  }

  const summary = summaryQuery.data?.data
  const incomes = incomesQuery.data?.data ?? []
  const ledger = ledgerQuery.data?.data ?? []
  const salaryRegister = salariesQuery.data?.data

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="Accounting"
        description="Income, expenses, salary expenses and the posting ledger."
      >
        {canCreateIncome && (
          <Button size="sm" onClick={() => setIncomeOpen(true)}>
            Record income
          </Button>
        )}
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Kpi label="Income" value={formatCurrency(summary?.income ?? 0)} tone="text-success" icon={<ArrowUpRight className="h-4 w-4" />} />
        <Kpi label="Expenses" value={formatCurrency(summary?.expense ?? 0)} tone="text-destructive" icon={<ArrowDownRight className="h-4 w-4" />} />
        <Kpi label="Net Profit" value={formatCurrency(summary?.net_profit ?? 0)} tone="text-primary" icon={<Scale className="h-4 w-4" />} />
        <Kpi label="Salaries" value={formatCurrency(summary?.salaries ?? 0)} tone="text-warning" icon={<Wallet className="h-4 w-4" />} />
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="incomes">Incomes</TabsTrigger>
          <TabsTrigger value="ledger">Ledger</TabsTrigger>
          <TabsTrigger value="salaries">Salaries</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-3">
          {summaryQuery.isLoading && <LoadingState rows={4} />}
          {summaryQuery.isError && <ErrorState error={summaryQuery.error} />}
          {summary && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Category breakdown</CardTitle>
              </CardHeader>
              <CardContent className="px-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Category</TableHead>
                      <TableHead>Income</TableHead>
                      <TableHead>Expense</TableHead>
                      <TableHead>Net</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.by_category.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-sm text-muted-foreground">
                          No posted entries yet.
                        </TableCell>
                      </TableRow>
                    )}
                    {summary.by_category.map((row) => (
                      <TableRow key={row.category}>
                        <TableCell className="font-medium">{row.category}</TableCell>
                        <TableCell>{formatCurrency(row.income)}</TableCell>
                        <TableCell>{formatCurrency(row.expense)}</TableCell>
                        <TableCell className={cn('font-mono', row.net < 0 && 'text-destructive')}>
                          {formatCurrency(row.net)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="incomes" className="space-y-3">
          {incomesQuery.isLoading && <LoadingState rows={4} />}
          {incomesQuery.isError && <ErrorState error={incomesQuery.error} />}
          {incomes.length === 0 && !incomesQuery.isLoading && (
            <EmptyState title="No incomes" description="Record an income or complete a sale." />
          )}
          {incomes.length > 0 && (
            <Card>
              <CardContent className="px-0 pt-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Reference</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {incomes.map((income) => (
                      <TableRow key={income.id}>
                        <TableCell className="font-mono text-xs">{income.reference}</TableCell>
                        <TableCell>
                          {income.description}
                          {income.receipt_path && (
                            <a
                              href={income.receipt_path}
                              target="_blank"
                              rel="noreferrer"
                              className="ml-2 text-xs text-primary underline"
                            >
                              evidence
                            </a>
                          )}
                        </TableCell>
                        <TableCell>{income.category ?? '—'}</TableCell>
                        <TableCell>{formatDate(income.income_date)}</TableCell>
                        <TableCell className="font-mono">{formatCurrency(income.amount)}</TableCell>
                        <TableCell><StatusBadge status={income.status} /></TableCell>
                        <TableCell>
                          {income.status === 'pending' && can('finance.payment_approve') && (
                            <div className="flex gap-1">
                              <Button size="sm" variant="outline" onClick={() => decideIncome.mutate({ id: income.id, decision: 'approved' })}>
                                Approve
                              </Button>
                              {can('finance.payment_reject') && (
                                <Button size="sm" variant="ghost" onClick={() => decideIncome.mutate({ id: income.id, decision: 'rejected' })}>
                                  Reject
                                </Button>
                              )}
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="ledger">
          {ledgerQuery.isLoading && <LoadingState rows={4} />}
          <Card>
            <CardContent className="px-0 pt-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledger.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell>{formatDate(entry.entry_date)}</TableCell>
                      <TableCell className="font-mono text-xs">{entry.reference}</TableCell>
                      <TableCell>{entry.category ?? '—'}</TableCell>
                      <TableCell>
                        <Badge variant={entry.direction === 'credit' ? 'success' : 'destructive'}>
                          {entry.direction}
                        </Badge>
                      </TableCell>
                      <TableCell className={cn('font-mono', entry.direction === 'credit' ? 'text-success' : 'text-destructive')}>
                        {entry.direction === 'credit' ? '+' : '-'}
                        {formatCurrency(entry.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="salaries" className="space-y-3">
          {canManageSalary && (
            <Button size="sm" onClick={() => setSalaryOpen(true)}>
              Create salary expense
            </Button>
          )}
          {salariesQuery.isLoading && <LoadingState rows={3} />}
          {salaryRegister && (
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">Salary register · {formatDate(salaryRegister.month)}</CardTitle>
                <span className="font-mono text-xs text-muted-foreground">
                  {formatNumber(salaryRegister.staff.length)} staff · {formatCurrency(salaryRegister.paid_total)} paid
                </span>
              </CardHeader>
              <CardContent className="px-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Staff</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Monthly salary</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {salaryRegister.staff.map((row) => (
                      <TableRow key={row.staff_id}>
                        <TableCell className="font-medium">{row.name}</TableCell>
                        <TableCell className="font-mono text-xs">{row.email}</TableCell>
                        <TableCell>{formatCurrency(row.monthly_salary)}</TableCell>
                        <TableCell><StatusBadge status={row.status === 'paid' ? 'approved' : 'pending'} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="categories" className="space-y-3">
          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                <CardTitle className="text-sm">Income categories</CardTitle>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {categoriesQuery.data?.data.length ?? 0}
                </span>
              </CardHeader>
              <CardContent className="space-y-3">
                <ul className="space-y-1.5">
                  {(categoriesQuery.data?.data ?? []).map((category) => (
                    <li
                      key={category.id}
                      className="flex items-center justify-between rounded-lg bg-surface-sunken px-3 py-2 text-sm"
                    >
                      <span className="font-medium text-foreground">{category.name}</span>
                      {category.code && (
                        <span className="font-mono text-[10px] text-muted-foreground">{category.code}</span>
                      )}
                    </li>
                  ))}
                </ul>
                {canCreateIncome && (
                  <div className="flex gap-2 border-t border-border pt-3">
                    <Input
                      value={incomeCategoryName}
                      onChange={(event) => setIncomeCategoryName(event.target.value)}
                      placeholder="New income category"
                      className="h-9"
                    />
                    <Button
                      size="sm"
                      loading={createIncomeCategory.isPending}
                      disabled={!incomeCategoryName.trim()}
                      onClick={() => createIncomeCategory.mutate()}
                    >
                      Add
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                <CardTitle className="text-sm">Expense categories</CardTitle>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {expenseCategoriesQuery.data?.data.length ?? 0}
                </span>
              </CardHeader>
              <CardContent className="space-y-3">
                <ul className="space-y-1.5">
                  {(expenseCategoriesQuery.data?.data ?? []).map((category) => (
                    <li
                      key={category.id}
                      className="rounded-lg bg-surface-sunken px-3 py-2 text-sm font-medium text-foreground"
                    >
                      {category.name}
                    </li>
                  ))}
                </ul>
                {canCreateIncome && (
                  <div className="flex gap-2 border-t border-border pt-3">
                    <Input
                      value={expenseCategoryName}
                      onChange={(event) => setExpenseCategoryName(event.target.value)}
                      placeholder="New expense category"
                      className="h-9"
                    />
                    <Button
                      size="sm"
                      loading={createExpenseCategory.isPending}
                      disabled={!expenseCategoryName.trim()}
                      onClick={() => createExpenseCategory.mutate()}
                    >
                      Add
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={incomeOpen} onOpenChange={setIncomeOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Record income</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Category</Label>
              <Select
                value={incomeForm.income_category_id}
                onValueChange={(value) => setIncomeForm({ ...incomeForm, income_category_id: value })}
              >
                <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                <SelectContent>
                  {(categoriesQuery.data?.data ?? []).map((category) => (
                    <SelectItem key={category.id} value={String(category.id)}>{category.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Description</Label>
              <Input value={incomeForm.description} onChange={(e) => setIncomeForm({ ...incomeForm, description: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>Amount</Label>
              <Input type="number" min={0} step="0.01" value={incomeForm.amount} onChange={(e) => setIncomeForm({ ...incomeForm, amount: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>Date</Label>
              <Input type="date" value={incomeForm.income_date} onChange={(e) => setIncomeForm({ ...incomeForm, income_date: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>Receipt / evidence (optional)</Label>
              <Input
                type="file"
                accept="image/*,.pdf"
                onChange={(e) => setIncomeReceipt(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIncomeOpen(false)}>Cancel</Button>
            <Button
              loading={createIncome.isPending}
              disabled={!incomeForm.income_category_id || !incomeForm.description || !incomeForm.amount}
              onClick={() => createIncome.mutate()}
            >
              Submit for approval
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={salaryOpen} onOpenChange={setSalaryOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Create salary expense</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Staff</Label>
              <Select value={salaryForm.staff_id} onValueChange={(value) => setSalaryForm({ ...salaryForm, staff_id: value })}>
                <SelectTrigger><SelectValue placeholder="Select staff" /></SelectTrigger>
                <SelectContent>
                  {(salaryRegister?.staff ?? []).map((row) => (
                    <SelectItem key={row.staff_id} value={String(row.staff_id)}>
                      {row.name} · {formatCurrency(row.monthly_salary)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Month</Label>
              <Input type="date" value={salaryForm.salary_month} onChange={(e) => setSalaryForm({ ...salaryForm, salary_month: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSalaryOpen(false)}>Cancel</Button>
            <Button loading={createSalary.isPending} disabled={!salaryForm.staff_id} onClick={() => createSalary.mutate()}>
              Submit for approval
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Kpi({
  label,
  value,
  tone,
  icon,
}: {
  label: string
  value: string
  tone: string
  icon: ReactNode
}) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
        <span className={tone}>{icon}</span>
      </div>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone)}>{value}</p>
    </div>
  )
}
