import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Eye, Receipt } from 'lucide-react'
import type { CardAction } from '@/components/common/card-actions'
import { supplierPayableApi, type SupplierPayment } from '@/lib/api/endpoints/supplier-payables'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'

/** 1 Payment -> 1 Receipt: confirm to generate the receipt or view it when it exists. */
export function usePaymentReceiptAction(onChanged?: () => void) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const generate = useMutation({
    mutationFn: (payment: SupplierPayment) => supplierPayableApi.confirmPayment(payment.id),
    onSuccess: () => {
      toast.success('Payment confirmed and receipt generated')
      void queryClient.invalidateQueries({ queryKey: ['supplier'] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-profile'] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] })
      onChanged?.()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not generate receipt'),
  })

  const actionFor = (payment: SupplierPayment): CardAction => ({
    label: payment.receipt_id ? 'View receipt' : 'Generate receipt',
    icon: payment.receipt_id ? <Eye className="h-3.5 w-3.5" /> : <Receipt className="h-3.5 w-3.5" />,
    loading: generate.isPending,
    onClick: () => {
      if (payment.receipt_id) {
        navigate(`/suppliers/payments/${payment.id}`)
      } else {
        generate.mutate(payment)
      }
    },
  })

  return { actionFor }
}
