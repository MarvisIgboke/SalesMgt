import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Eye, Receipt } from 'lucide-react'
import type { CardAction } from '@/components/common/card-actions'
import { supplierPayableApi } from '@/lib/api/endpoints/supplier-payables'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'

type PaymentRef = {
  id?: number
  supplier_payment_id?: number | null
  receipt_id?: number | null
  receipt_reference?: string | null
  status?: string
}

/** 1 Payment -> 1 Receipt: confirm to generate the receipt or view it when it exists. */
export function usePaymentReceiptAction(onChanged?: () => void) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const generate = useMutation({
    mutationFn: (payment: PaymentRef) => supplierPayableApi.confirmPayment(payment.id ?? payment.supplier_payment_id ?? 0),
    onSuccess: () => {
      toast.success('Payment confirmed and receipt generated')
      void queryClient.invalidateQueries({ queryKey: ['supplier'] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-profile'] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] })
      onChanged?.()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not generate receipt'),
  })

  const actionFor = (payment: PaymentRef): CardAction | null => {
    const paymentId = payment.id ?? payment.supplier_payment_id
    if (! paymentId) return null
    return {
      label: payment.receipt_id || payment.receipt_reference ? 'View receipt' : 'Generate receipt',
      icon: payment.receipt_id || payment.receipt_reference ? <Eye className="h-3.5 w-3.5" /> : <Receipt className="h-3.5 w-3.5" />,
      loading: generate.isPending,
      onClick: () => {
        if (payment.receipt_id || payment.receipt_reference) {
          navigate(`/suppliers/payments/${paymentId}`)
        } else {
          generate.mutate(payment)
        }
      },
    }
  }

  return { actionFor }
}
