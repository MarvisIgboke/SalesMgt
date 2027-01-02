import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BadgeCheck,
  Building2,
  CreditCard,
  Download,
  Landmark,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/common/empty-state'
import { LoadingState } from '@/components/common/loading-state'
import {
  staffBankAccountsApi,
  type StaffBankAccount,
  type StaffBankAccountInput,
} from '@/lib/api/endpoints/staff-bank-accounts'
import { useAuthStore } from '@/stores/auth'
import { usePermissions } from '@/lib/use-permissions'
import { ApiError } from '@/lib/api/errors'
import { toast } from '@/components/ui/sonner'
import { cn, formatDateTime, triggerDownload } from '@/lib/utils'

const Surface = 'rounded-2xl border border-border/70 bg-gradient-to-b from-card to-surface-elevated/40 p-4 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.45)]'

function statusBadge(status: StaffBankAccount['status']) {
  if (status === 'active') return <Badge variant="success">Verified · Active</Badge>
  if (status === 'pending_verification') return <Badge variant="warning">Pending finance verification</Badge>
  if (status === 'rejected') return <Badge variant="destructive">Rejected</Badge>
  return <Badge variant="outline">Inactive</Badge>
}

export function StaffBankAccountTab({ staffId, staffName }: { staffId: number; staffName: string }) {
  const queryClient = useQueryClient()
  const roles = useAuthStore((s) => s.session?.user.roles ?? [])
  const { can } = usePermissions()
  const isAdmin = roles.includes('Super Admin') || roles.includes('Business Admin')
  const canFull = can('finance.payment_approve') || can('finance.view') || can('staff.edit') || isAdmin
  const canVerify = can('finance.payment_approve') || isAdmin
  const canManage = can('hr.manage') || can('staff.edit') || can('finance.view') || isAdmin

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<StaffBankAccount | null>(null)
  const [form, setForm] = useState({
    account_name: '', account_number: '', bank_name: '',
    bank_code: '', branch_name: '', swift_code: '', is_primary: true,
  })

  const query = useQuery({
    queryKey: ['staff-bank-accounts', staffId],
    queryFn: () => staffBankAccountsApi.list({ user_id: staffId }),
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['staff-bank-accounts'] })

  const save = useMutation({
    mutationFn: () => {
      const payload: Omit<StaffBankAccountInput, 'user_id'> = {
        account_name: form.account_name.trim(),
        account_number: form.account_number.trim(),
        bank_name: form.bank_name.trim(),
        bank_code: form.bank_code.trim() || undefined,
        branch_name: form.branch_name.trim() || undefined,
        swift_code: form.swift_code.trim() || undefined,
        is_primary: form.is_primary,
      }
      return editing
        ? staffBankAccountsApi.update(editing.id, payload)
        : staffBankAccountsApi.create({ user_id: staffId, ...payload })
    },
    onSuccess: () => {
      toast.success(editing ? 'Bank account updated — sent for verification' : 'Bank account attached — sent to finance for verification')
      setFormOpen(false)
      setEditing(null)
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not save bank account'),
  })

  const decide = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'verify' | 'reject' | 'deactivate' }) => {
      if (action === 'verify') return staffBankAccountsApi.verify(id)
      if (action === 'reject') return staffBankAccountsApi.reject(id, 'Details did not pass finance verification')
      return staffBankAccountsApi.deactivate(id)
    },
    onSuccess: (_, vars) => {
      toast.success(vars.action === 'verify' ? 'Bank account verified and active' : vars.action === 'reject' ? 'Bank account rejected' : 'Bank account deactivated')
      reload()
      void queryClient.invalidateQueries({ queryKey: ['staff-bank-instruction'] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not update bank account'),
  })

  const downloadInstruction = useMutation({
    mutationFn: () => {
      const now = new Date()
      const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      return staffBankAccountsApi.instructionExcel(month)
    },
    onSuccess: (blob) => {
      triggerDownload(blob, 'bank-payment-instruction-current-month.xlsx')
      toast.success('Monthly bank payment instruction downloaded')
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not download instruction'),
  })

  const openCreate = () => {
    setEditing(null)
    setForm({ account_name: staffName, account_number: '', bank_name: '', bank_code: '', branch_name: '', swift_code: '', is_primary: true })
    setFormOpen(true)
  }

  const openEdit = (account: StaffBankAccount) => {
    setEditing(account)
    setForm({
      account_name: account.account_name,
      account_number: canFull ? account.account_number : '',
      bank_name: account.bank_name,
      bank_code: account.bank_code ?? '',
      branch_name: account.branch_name ?? '',
      swift_code: account.swift_code ?? '',
      is_primary: account.is_primary,
    })
    setFormOpen(true)
  }

  const accounts = query.data?.data ?? []
  const active = accounts.find((a) => a.status === 'active' && a.is_primary)
    ?? accounts.find((a) => a.status === 'active')

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-gradient-to-r from-surface-elevated via-card to-surface-elevated/60 px-4 py-3 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
            <Landmark className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Salary disbursement</p>
            <p className="truncate text-xs font-semibold text-foreground">Verified bank account required for the monthly bank payment instruction</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && <Button size="sm" onClick={openCreate}><Plus className="h-4 w-4" /> {active ? 'Replace account' : 'Attach bank account'}</Button>}
          <Button size="sm" variant="outline" loading={downloadInstruction.isPending} onClick={() => downloadInstruction.mutate()}>
            <Download className="h-4 w-4" /> Bank instruction (.xlsx)
          </Button>
        </div>
      </div>

      {query.isLoading && <LoadingState rows={3} />}

      {!query.isLoading && accounts.length === 0 && (
        <EmptyState
          icon={<CreditCard className="h-6 w-6" />}
          title="No bank account attached"
          description="Attach this staff member's bank details. Finance must verify the account before it appears on the monthly bank payment instruction."
        />
      )}

      {accounts.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {accounts.map((account) => (
            <div key={account.id} className={cn(Surface, account.status === 'active' && 'border-success/30')}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className={cn(
                    'grid h-10 w-10 shrink-0 place-items-center rounded-xl border',
                    account.status === 'active'
                      ? 'border-success/30 bg-success/10 text-success'
                      : account.status === 'pending_verification'
                        ? 'border-warning/30 bg-warning/10 text-warning'
                        : 'border-border bg-surface-sunken text-muted-foreground',
                  )}>
                    {account.status === 'active' ? <ShieldCheck className="h-5 w-5" /> : <Building2 className="h-5 w-5" />}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {statusBadge(account.status)}
                      {account.is_primary && <Badge variant="outline">Primary</Badge>}
                    </div>
                    <p className="mt-2 truncate text-sm font-bold text-foreground">{account.bank_name}</p>
                    <p className="truncate text-xs text-muted-foreground">{account.account_name}</p>
                  </div>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2">
                  <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Account number</p>
                  <p className="mt-1 font-mono font-semibold text-foreground">{account.account_number}</p>
                </div>
                <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2">
                  <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Bank code / Branch</p>
                  <p className="mt-1 truncate font-mono font-semibold text-foreground">
                    {[account.bank_code, account.branch_name].filter(Boolean).join(' · ') || '—'}
                  </p>
                </div>
              </div>

              {!canFull && (
                <p className="mt-2 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <ShieldAlert className="h-3 w-3" /> Full account number visible to Finance and Admin only.
                </p>
              )}

              {account.verified_at && (
                <p className="mt-2 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <BadgeCheck className="h-3 w-3 text-success" />
                  {account.status === 'active' ? 'Verified' : 'Reviewed'} by {account.verified_by_name ?? 'Finance'} · {formatDateTime(account.verified_at)}
                </p>
              )}
              {account.verification_note && (
                <p className="mt-1 text-[10px] text-muted-foreground">Note: {account.verification_note}</p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
                {account.status === 'pending_verification' && canVerify && (
                  <>
                    <Button size="sm" loading={decide.isPending} onClick={() => decide.mutate({ id: account.id, action: 'verify' })}>
                      <BadgeCheck className="h-3.5 w-3.5" /> Verify
                    </Button>
                    <Button size="sm" variant="outline" className="text-destructive" loading={decide.isPending} onClick={() => decide.mutate({ id: account.id, action: 'reject' })}>
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </Button>
                  </>
                )}
                {account.status !== 'active' && canManage && (
                  <Button size="sm" variant="ghost" onClick={() => openEdit(account)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                )}
                {account.status === 'active' && (canManage || canVerify) && (
                  <Button size="sm" variant="ghost" className="text-destructive" loading={decide.isPending} onClick={() => decide.mutate({ id: account.id, action: 'deactivate' })}>
                    Deactivate
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit bank account' : 'Attach bank account'}</DialogTitle>
            <DialogDescription>
              {staffName}'s details will be submitted to Finance for verification before inclusion in the monthly bank payment instruction.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Account name</Label>
              <Input value={form.account_name} onChange={(e) => setForm((p) => ({ ...p, account_name: e.target.value }))} placeholder="Name on bank account" />
            </div>
            <div className="grid gap-1.5">
              <Label>Account number</Label>
              <Input value={form.account_number} onChange={(e) => setForm((p) => ({ ...p, account_number: e.target.value }))} placeholder="Enter account number" inputMode="numeric" />
            </div>
            <div className="grid gap-1.5">
              <Label>Bank name</Label>
              <Input value={form.bank_name} onChange={(e) => setForm((p) => ({ ...p, bank_name: e.target.value }))} placeholder="e.g. Zenith Bank" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>Bank code (optional)</Label>
                <Input value={form.bank_code} onChange={(e) => setForm((p) => ({ ...p, bank_code: e.target.value }))} placeholder="e.g. 057" />
              </div>
              <div className="grid gap-1.5">
                <Label>Branch (optional)</Label>
                <Input value={form.branch_name} onChange={(e) => setForm((p) => ({ ...p, branch_name: e.target.value }))} placeholder="Branch name" />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>SWIFT / BIC (optional)</Label>
              <Input value={form.swift_code} onChange={(e) => setForm((p) => ({ ...p, swift_code: e.target.value }))} placeholder="Optional" />
            </div>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={form.is_primary}
                onChange={(e) => setForm((p) => ({ ...p, is_primary: e.target.checked }))}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              Primary account for salary payments
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button
              loading={save.isPending}
              disabled={!form.account_name.trim() || !form.account_number.trim() || !form.bank_name.trim()}
              onClick={() => save.mutate()}
            >
              {editing ? 'Save & resubmit' : 'Attach & send for verification'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
