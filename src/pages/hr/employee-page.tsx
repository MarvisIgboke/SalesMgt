import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, Image as ImageIcon, Plus, Upload } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { CardList, ListCard } from '@/components/common/card-list'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { hrApi, type HrEmployee, type HrPayslip } from '@/lib/api/endpoints/hr'
import { SupplierDocumentView } from '@/components/suppliers/supplier-document-view'
import { downloadPayslipImage, downloadPayslipPdf, payslipDocument } from '@/features/hr/payslip-document'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency, formatDateTime } from '@/lib/utils'

const PROFILE_FIELDS: Array<{ key: keyof HrEmployee; label: string }> = [
  { key: 'employee_code', label: 'Employee code' },
  { key: 'job_title', label: 'Job title' },
  { key: 'employment_type', label: 'Employment type' },
  { key: 'hire_date', label: 'Hire date' },
  { key: 'date_of_birth', label: 'Date of birth' },
  { key: 'sex', label: 'Sex' },
  { key: 'marital_status', label: 'Marital status' },
  { key: 'nationality', label: 'Nationality' },
  { key: 'address', label: 'Address' },
  { key: 'city', label: 'City' },
  { key: 'state', label: 'State' },
  { key: 'postal_code', label: 'Postal code' },
  { key: 'emergency_contact_name', label: 'Emergency contact' },
  { key: 'emergency_contact_phone', label: 'Emergency phone' },
  { key: 'next_of_kin_name', label: 'Next of kin' },
  { key: 'next_of_kin_relationship', label: 'Relationship' },
]

export function EmployeePage() {
  const { id } = useParams()
  const userId = Number(id)
  const navigate = useNavigate()
  const { can } = usePermissions()
  const queryClient = useQueryClient()

  const [editOpen, setEditOpen] = useState(false)
  const [form, setForm] = useState<Record<string, string>>({})
  const [docName, setDocName] = useState('')
  const [docType, setDocType] = useState('')
  const [docFile, setDocFile] = useState<File | null>(null)
  const [payslip, setPayslip] = useState<HrPayslip | null>(null)

  const employee = useQuery({
    queryKey: ['hr', 'employee', userId],
    queryFn: () => hrApi.employee(userId),
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['hr', 'employee', userId] })

  const save = useMutation({
    mutationFn: () => hrApi.updateProfile(userId, form),
    onSuccess: () => { toast.success('Profile updated'); setEditOpen(false); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not update profile'),
  })
  const upload = useMutation({
    mutationFn: () => hrApi.uploadDocument(userId, { name: docName, type: docType || undefined, file: docFile! }),
    onSuccess: () => { toast.success('Document uploaded'); setDocName(''); setDocType(''); setDocFile(null); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not upload document'),
  })
  const removeDoc = useMutation({
    mutationFn: (docId: number) => hrApi.deleteDocument(docId),
    onSuccess: reload,
  })

  const openPayslip = async () => {
    try {
      const res = await hrApi.employeePayslip(userId)
      setPayslip(res.data)
    } catch {
      toast.error('No payslip found for this month')
    }
  }

  const openEdit = () => {
    const data = employee.data?.data
    if (!data) return
    setForm(Object.fromEntries(PROFILE_FIELDS.map((field) => [field.key, String(data[field.key] ?? '')])))
    setEditOpen(true)
  }

  if (employee.isLoading) return <LoadingState rows={5} />
  if (employee.isError || !employee.data) return <ErrorState error={employee.error} onRetry={() => employee.refetch()} />

  const data = employee.data.data
  const canManage = can('hr.manage')

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title={data.name ?? 'Employee'} description={`${data.employee_code ?? '—'} · ${data.job_title ?? data.position ?? 'Staff'}`}>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate('/staff/hr')}><ArrowLeft className="h-4 w-4" /> HR</Button>
          {canManage && <Button size="sm" onClick={openEdit}>Edit profile</Button>}
          <Button variant="outline" size="sm" onClick={() => void openPayslip()}>Payslip</Button>
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        <Card><CardContent className="pt-4"><p className="font-mono text-[9px] uppercase text-muted-foreground">Age</p><p className="font-mono text-lg font-bold">{data.age ?? '—'}</p></CardContent></Card>
        <Card><CardContent className="pt-4"><p className="font-mono text-[9px] uppercase text-muted-foreground">Sex</p><p className="font-mono text-lg font-bold">{data.sex ?? '—'}</p></CardContent></Card>
        <Card><CardContent className="pt-4"><p className="font-mono text-[9px] uppercase text-muted-foreground">Marital status</p><p className="font-mono text-lg font-bold">{data.marital_status ?? '—'}</p></CardContent></Card>
        <Card><CardContent className="pt-4"><p className="font-mono text-[9px] uppercase text-muted-foreground">Salary</p><p className="font-mono text-lg font-bold">{formatCurrency(data.salary)}</p></CardContent></Card>
        <Card><CardContent className="pt-4"><p className="font-mono text-[9px] uppercase text-muted-foreground">Status</p><p className="font-mono text-lg font-bold">{data.is_active ? 'Active' : 'Inactive'}</p></CardContent></Card>
      </div>

      <Card>
        <CardContent className="pt-4">
          <p className="mb-3 text-sm font-semibold">Personal details</p>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            {PROFILE_FIELDS.map((field) => (
              <div key={String(field.key)} className="min-w-0">
                <dt className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{field.label}</dt>
                <dd className="truncate text-sm">{String(data[field.key] ?? '—')}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Leave balances</h2>
        <CardList>
          {(data.leave_balances ?? []).map((balance) => (
            <ListCard
              key={balance.id}
              title={balance.leave_type ?? `Type ${balance.leave_type_id}`}
              subtitle={`${balance.year} · ${balance.code ?? ''}`}
              meta={<Badge variant={balance.remaining > 0 ? 'success' : 'destructive'}>{balance.remaining} left</Badge>}
              fields={[
                { label: 'Opening', value: String(balance.opening), mono: true },
                { label: 'Used', value: String(balance.used), mono: true },
              ]}
            />
          ))}
        </CardList>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Documents</h2>
          {canManage && <Button size="sm" variant="outline" onClick={() => document.getElementById('hr-doc-upload')?.click()}><Upload className="h-4 w-4" /> Upload</Button>}
          <input
            id="hr-doc-upload" type="file" className="hidden"
            onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
          />
        </div>
        {canManage && (
          <Card>
            <CardContent className="flex flex-wrap items-end gap-2 pt-4">
              <div className="grid gap-1.5"><Label>Name</Label><Input value={docName} onChange={(e) => setDocName(e.target.value)} placeholder="e.g. Employment contract" /></div>
              <div className="grid gap-1.5"><Label>Type</Label><Input value={docType} onChange={(e) => setDocType(e.target.value)} placeholder="Contract / ID" /></div>
              <p className="font-mono text-[10px] text-muted-foreground">{docFile?.name ?? 'Choose a file above'}</p>
              <Button size="sm" disabled={!docName || !docFile} loading={upload.isPending} onClick={() => upload.mutate()}><Plus className="h-4 w-4" /> Add document</Button>
            </CardContent>
          </Card>
        )}
        <CardList>
          {(data.documents ?? []).map((doc) => (
            <ListCard
              key={doc.id}
              title={doc.name}
              subtitle={doc.type ?? 'Document'}
              meta={<a href={doc.path} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">Open</a>}
              fields={[{ label: 'Uploaded', value: formatDateTime(doc.uploaded_at ?? ''), mono: true }]}
              actions={canManage ? <Button variant="ghost" size="sm" onClick={() => removeDoc.mutate(doc.id)}>Remove</Button> : undefined}
            />
          ))}
        </CardList>
      </section>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>Edit employee profile</DialogTitle></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {PROFILE_FIELDS.map((field) => (
              <div key={String(field.key)} className="grid gap-1.5">
                <Label>{field.label}</Label>
                <Input
                  value={form[String(field.key)] ?? ''}
                  onChange={(e) => setForm((prev) => ({ ...prev, [String(field.key)]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button loading={save.isPending} onClick={() => save.mutate()}>Save changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={payslip !== null} onOpenChange={(open) => !open && setPayslip(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>{payslip?.reference ?? 'Payslip'}</DialogTitle></DialogHeader>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => payslip && downloadPayslipPdf(payslip)}><Download className="h-4 w-4" /> PDF</Button>
            <Button variant="outline" size="sm" onClick={async () => { if (payslip) { try { await downloadPayslipImage(payslip) } catch { toast.error('Could not export image') } } }}><ImageIcon className="h-4 w-4" /> Image</Button>
          </div>
          {payslip && <SupplierDocumentView document={payslipDocument(payslip)} />}
          <DialogFooter><Button variant="outline" onClick={() => setPayslip(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
