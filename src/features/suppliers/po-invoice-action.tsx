import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Eye, FileText } from 'lucide-react'
import type { CardAction } from '@/components/common/card-actions'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { suppliersApi } from '@/lib/api/endpoints/suppliers'
import { supplierPayableApi } from '@/lib/api/endpoints/supplier-payables'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'

type PoRef = {
  id: number
  reference: string
  supplier_id?: number | null
  invoice_id?: number | null
}

/** 1 PO -> 1 Invoice: generate the single invoice or view it when it exists. */
export function usePoInvoiceAction(defaultSupplierId?: number, onChanged?: () => void) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [choosingPo, setChoosingPo] = useState<PoRef | null>(null)
  const [supplierId, setSupplierId] = useState('')

  const suppliers = useQuery({
    queryKey: ['supplier-profile', 'po-suppliers'],
    queryFn: () => suppliersApi.list({ per_page: 100 }),
    enabled: choosingPo !== null,
  })

  const generate = useMutation({
    mutationFn: ({ po, supplier }: { po: PoRef; supplier: number }) =>
      supplierPayableApi.createInvoice({
        supplier_id: supplier,
        purchase_order_id: po.id,
        source: 'purchase_order',
        source_reference: po.reference,
      }),
    onSuccess: (res) => {
      toast.success(`Invoice ${res.data.reference} generated from PO`)
      setChoosingPo(null)
      void queryClient.invalidateQueries({ queryKey: ['supplier-profile'] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-payables'] })
      void queryClient.invalidateQueries({ queryKey: ['purchasing'] })
      onChanged?.()
      navigate(`/suppliers/invoices/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not generate invoice'),
  })

  const actionFor = (po: PoRef): CardAction => ({
    label: po.invoice_id ? 'View invoice' : 'Generate invoice',
    icon: po.invoice_id ? <Eye className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />,
    onClick: () => {
      if (po.invoice_id) {
        navigate(`/suppliers/invoices/${po.invoice_id}`)
        return
      }
      const supplier = po.supplier_id ?? defaultSupplierId
      if (supplier) {
        generate.mutate({ po, supplier })
      } else {
        setSupplierId('')
        setChoosingPo(po)
      }
    },
  })

  const dialog: ReactNode = (
    <Dialog open={choosingPo !== null} onOpenChange={(open) => !open && setChoosingPo(null)}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Generate invoice · {choosingPo?.reference}</DialogTitle>
          <DialogDescription>Choose the supplier for this purchase order to generate its single invoice.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label>Supplier</Label>
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="">Select supplier</option>
            {(suppliers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setChoosingPo(null)}>Cancel</Button>
          <Button
            loading={generate.isPending}
            disabled={!supplierId || !choosingPo}
            onClick={() => choosingPo && generate.mutate({ po: choosingPo, supplier: Number(supplierId) })}
          >
            Generate invoice
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  return { actionFor, dialog }
}
