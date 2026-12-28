import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { customerDepositApi } from '@/lib/api/endpoints/customer-deposits'
import { customersApi } from '@/lib/api/endpoints/customers'
import { customerSessionApi } from '@/lib/api/endpoints/customer-sessions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'

export function NewDepositDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const [newCustomer, setNewCustomer] = useState('')
  const [newAmount, setNewAmount] = useState('')
  const [newMethod, setNewMethod] = useState('cash')
  const [newNotes, setNewNotes] = useState('')

  const customers = useQuery({
    queryKey: ['customers', 'deposit-picker'],
    queryFn: () => customersApi.list({ per_page: 100 }),
    enabled: open,
  })
  const openSessions = useQuery({
    queryKey: ['customer-sessions', 'open', 'deposit-picker'],
    queryFn: () => customerSessionApi.list({ status: 'open', per_page: 100 }),
    enabled: open,
  })

  const close = () => {
    setNewCustomer('')
    setNewAmount('')
    setNewNotes('')
    onOpenChange(false)
  }

  const create = useMutation({
    mutationFn: () => customerDepositApi.create({
      customer_id: Number(newCustomer),
      amount: Number(newAmount),
      method: newMethod,
      notes: newNotes || undefined,
    }),
    onSuccess: (res) => {
      toast.success(`Deposit ${res.data.reference} recorded and receipt issued.`)
      close()
      onSaved()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record deposit'),
  })

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New customer deposit</DialogTitle>
          <DialogDescription>
            Requires an open session for the customer. A deposit receipt is issued immediately.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Customer</Label>
            <Select value={newCustomer} onValueChange={setNewCustomer}>
              <SelectTrigger><SelectValue placeholder="Select customer" /></SelectTrigger>
              <SelectContent>
                {(customers.data?.data ?? []).map((customer) => (
                  <SelectItem key={customer.id} value={String(customer.id)}>{customer.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {newCustomer && !(openSessions.data?.data ?? []).some((s) => s.customer_id === Number(newCustomer)) && (
              <p className="text-[10px] text-warning">This customer has no open session. Open a session first.</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>Amount</Label>
              <Input type="number" min="0.01" step="0.01" value={newAmount} onChange={(e) => setNewAmount(e.target.value)} placeholder="0.00" />
            </div>
            <div className="grid gap-1.5">
              <Label>Method</Label>
              <Select value={newMethod} onValueChange={setNewMethod}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="bank_transfer">Bank transfer</SelectItem>
                  <SelectItem value="card">Card</SelectItem>
                  <SelectItem value="online">Online</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Notes (optional)</Label>
            <Input value={newNotes} onChange={(e) => setNewNotes(e.target.value)} placeholder="Reason or reference" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button loading={create.isPending} disabled={!newCustomer || Number(newAmount) <= 0} onClick={() => create.mutate()}>
            Record deposit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
