import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Store } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { suppliersApi, type SupplierInput } from '@/lib/api/endpoints/suppliers'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency, formatDateTime } from '@/lib/utils'

export function SupplierProfilePage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { canAny } = usePermissions()
  const canEdit = canAny('suppliers.create', 'purchases.create')
  const supplierId = Number(id)

  const supplier = useQuery({
    queryKey: ['supplier-profile', supplierId],
    queryFn: () => suppliersApi.get(supplierId),
    enabled: Number.isFinite(supplierId),
  })

  const [form, setForm] = useState<SupplierInput | null>(null)
  const currentForm = form ?? {
    name: supplier.data?.data.name ?? '',
    contact_name: supplier.data?.data.contact_name ?? '',
    phone: supplier.data?.data.phone ?? '',
    email: supplier.data?.data.email ?? '',
    address: supplier.data?.data.address ?? '',
    description: supplier.data?.data.description ?? '',
  }

  const save = useMutation({
    mutationFn: () => suppliersApi.update(supplierId, currentForm),
    onSuccess: () => {
      toast.success('Supplier updated')
      setForm(null)
      void queryClient.invalidateQueries({ queryKey: ['supplier-profile', supplierId] })
    },
    onError: (error) => toast.error('Could not save supplier', { description: error instanceof ApiError ? error.message : undefined }),
  })

  if (supplier.isLoading) return <LoadingState rows={4} />
  if (supplier.isError) return <ErrorState error={supplier.error} onRetry={() => supplier.refetch()} />

  const data = supplier.data?.data
  if (!data) return <LoadingState rows={4} />

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title={data.name} description="Supplier profile and contact details.">
        <Button variant="outline" size="sm" onClick={() => navigate('/suppliers')}><ArrowLeft className="h-4 w-4" /> Suppliers</Button>
      </PageHeader>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card><CardContent className="pt-4">
          <p className="font-mono text-[9px] uppercase text-muted-foreground">Total spend</p>
          <p className="mt-1 font-mono text-lg font-bold">{formatCurrency(data.total_purchases)}</p>
        </CardContent></Card>
        <Card><CardContent className="pt-4">
          <p className="font-mono text-[9px] uppercase text-muted-foreground">Outstanding</p>
          <p className="mt-1 font-mono text-lg font-bold">{formatCurrency(data.outstanding_balance)}</p>
        </CardContent></Card>
        <Card><CardContent className="pt-4">
          <p className="font-mono text-[9px] uppercase text-muted-foreground">Status</p>
          <Badge variant={data.is_active ? 'success' : 'outline'} className="mt-2">{data.is_active ? 'Active' : 'Disabled'}</Badge>
        </CardContent></Card>
      </div>

      <Card>
        <CardContent className="space-y-3 pt-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><Store className="h-4 w-4 text-primary" /> Details</h2>
            <p className="font-mono text-[10px] text-muted-foreground">Added {formatDateTime(data.created_at ?? '')}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label>Name</Label><Input disabled={!canEdit} value={currentForm.name} onChange={(event) => setForm({ ...currentForm, name: event.target.value })} /></div>
            <div className="grid gap-1.5"><Label>Contact</Label><Input disabled={!canEdit} value={currentForm.contact_name ?? ''} onChange={(event) => setForm({ ...currentForm, contact_name: event.target.value })} /></div>
            <div className="grid gap-1.5"><Label>Phone</Label><Input disabled={!canEdit} value={currentForm.phone ?? ''} onChange={(event) => setForm({ ...currentForm, phone: event.target.value })} /></div>
            <div className="grid gap-1.5"><Label>Email</Label><Input disabled={!canEdit} value={currentForm.email ?? ''} onChange={(event) => setForm({ ...currentForm, email: event.target.value })} /></div>
            <div className="grid gap-1.5 sm:col-span-2"><Label>Address</Label><Input disabled={!canEdit} value={currentForm.address ?? ''} onChange={(event) => setForm({ ...currentForm, address: event.target.value })} /></div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label>Description</Label>
              <textarea
                disabled={!canEdit}
                rows={4}
                value={currentForm.description ?? ''}
                onChange={(event) => setForm({ ...currentForm, description: event.target.value })}
                placeholder="What this supplier provides, product categories, notes…"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
              />
            </div>
          </div>
          {canEdit && (
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setForm(null)}>Reset</Button>
              <Button loading={save.isPending} disabled={!currentForm.name} onClick={() => save.mutate()}>Save changes</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
