import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Pencil, Plus, Trash2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { LoadingState } from '@/components/common/loading-state'
import { hrApi, type HrLeaveType, type HrLeaveTypeInput } from '@/lib/api/endpoints/hr'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency, formatNumber } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'

interface FormState {
  name: string
  code: string
  annual_days: string
  allowance_amount: string
  is_paid: boolean
  is_active: boolean
}

const EMPTY_FORM: FormState = { name: '', code: '', annual_days: '20', allowance_amount: '0', is_paid: true, is_active: true }

export function LeaveTypesSection() {
  const queryClient = useQueryClient()
  const data = useQuery({ queryKey: ['hr', 'leave-types', 'all'], queryFn: () => hrApi.leaveTypes({ all: true }) })
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['hr', 'leave-types'] })
  const onError = (err: Error) => toast.error(err instanceof ApiError ? err.message : 'Could not save leave type')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<HrLeaveType | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)

  const save = useMutation({
    mutationFn: () => {
      const input: HrLeaveTypeInput = {
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        annual_days: Number(form.annual_days),
        allowance_amount: Number(form.allowance_amount || 0),
        is_paid: form.is_paid,
        is_active: form.is_active,
      }
      return editing ? hrApi.updateLeaveType(editing.id, input) : hrApi.createLeaveType(input)
    },
    onSuccess: () => {
      toast.success(editing ? 'Leave type updated' : 'Leave type created')
      setModalOpen(false); setEditing(null); setForm(EMPTY_FORM)
      reload()
    },
    onError,
  })
  const remove = useMutation({
    mutationFn: (id: number) => hrApi.deleteLeaveType(id),
    onSuccess: () => { toast.success('Leave type deleted'); reload() },
    onError,
  })

  const openCreate = () => { setEditing(null); setForm(EMPTY_FORM); setModalOpen(true) }
  const openEdit = (type: HrLeaveType) => {
    setEditing(type)
    setForm({
      name: type.name,
      code: type.code,
      annual_days: String(type.annual_days),
      allowance_amount: String(type.allowance_amount),
      is_paid: type.is_paid,
      is_active: type.is_active,
    })
    setModalOpen(true)
  }

  const rows = data.data?.data ?? []
  const canSubmit = form.name.trim() !== '' && form.code.trim() !== ''
    && Number(form.annual_days) >= 0 && Number(form.annual_days) <= 365
    && Number(form.allowance_amount || 0) >= 0

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-primary" /> Leave Types
          </CardTitle>
          <CardDescription>
            Create, edit or remove leave categories, their annual entitlements and paid status.
          </CardDescription>
        </div>
        <Button size="sm" onClick={openCreate}><Plus className="h-4 w-4" /> New leave type</Button>
      </CardHeader>
      <CardContent>
        {data.isLoading && <LoadingState rows={3} />}
        {!data.isLoading && (
          <div className="overflow-x-auto rounded-xl border border-border/80">
            <Table>
              <TableHeader>
                <TableRow className="bg-surface-sunken/70">
                  <TableHead className="font-mono text-[10px] uppercase">Name</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Code</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase text-right">Annual days</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase text-right">Allowance</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Payment</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Status</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase text-right">Requests</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((type) => (
                  <TableRow key={type.id}>
                    <TableCell className="font-medium">{type.name}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{type.code}</TableCell>
                    <TableCell className="text-right font-mono text-xs">{formatNumber(type.annual_days)}</TableCell>
                    <TableCell className="text-right font-mono text-xs">{formatCurrency(type.allowance_amount)}</TableCell>
                    <TableCell><Badge variant={type.is_paid ? 'success' : 'outline'}>{type.is_paid ? 'Paid' : 'Unpaid'}</Badge></TableCell>
                    <TableCell><Badge variant={type.is_active ? 'success' : 'secondary'}>{type.is_active ? 'Active' : 'Inactive'}</Badge></TableCell>
                    <TableCell className="text-right font-mono text-xs text-muted-foreground">{formatNumber(type.requests_count ?? 0)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => openEdit(type)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          disabled={remove.isPending}
                          onClick={() => {
                            if (window.confirm(`Delete "${type.name}"? Leave types with existing requests cannot be deleted; deactivate it instead.`)) {
                              remove.mutate(type.id)
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <Dialog open={modalOpen} onOpenChange={(open) => { if (!open) { setModalOpen(false); setEditing(null) } }}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit leave type' : 'New leave type'}</DialogTitle>
            <DialogDescription>Set the name, code, annual entitlement and payment rules for this leave category.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            <div className="grid gap-1">
              <span className="font-mono text-[10px] uppercase text-muted-foreground">Name</span>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Annual Leave" />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1">
                <span className="font-mono text-[10px] uppercase text-muted-foreground">Code</span>
                <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="e.g. ANNUAL" />
              </div>
              <div className="grid gap-1">
                <span className="font-mono text-[10px] uppercase text-muted-foreground">Annual days</span>
                <Input type="number" min="0" max="365" step="0.5" value={form.annual_days} onChange={(e) => setForm({ ...form, annual_days: e.target.value })} />
              </div>
              <div className="grid gap-1">
                <span className="font-mono text-[10px] uppercase text-muted-foreground">Default allowance (₦)</span>
                <Input type="number" min="0" step="0.01" value={form.allowance_amount} onChange={(e) => setForm({ ...form, allowance_amount: e.target.value })} />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={form.is_paid} onChange={(e) => setForm({ ...form, is_paid: e.target.checked })} />
                Paid leave (deducts from balance)
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                Active (available for requests)
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button disabled={!canSubmit || save.isPending} onClick={() => save.mutate()}>
              {editing ? 'Save changes' : 'Create leave type'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
