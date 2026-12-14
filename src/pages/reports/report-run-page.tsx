import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Download, FileText, Image as ImageIcon, Printer, RotateCcw, Send, X } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { StatusBadge } from '@/components/common/status-badge'
import { ReportDocumentView } from '@/components/reports/report-document-view'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { reportRunApi } from '@/lib/api/endpoints/report-runs'
import { downloadReportImage, downloadReportPdf } from '@/features/reports/report-document'
import { usePermissions } from '@/lib/use-permissions'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { formatDateTime, saveBlob } from '@/lib/utils'

export function ReportRunPage() {
  const { id } = useParams()
  const runId = Number(id)
  const navigate = useNavigate()
  const { can } = usePermissions()
  const userId = useAuthStore((s) => s.session?.user.id)
  const queryClient = useQueryClient()

  const [reasonOpen, setReasonOpen] = useState<'return' | 'reject' | null>(null)
  const [reason, setReason] = useState('')
  const [submitOpen, setSubmitOpen] = useState(false)
  const [recipients, setRecipients] = useState<number[]>([])

  const run = useQuery({
    queryKey: ['reports', 'run', runId],
    queryFn: () => reportRunApi.get(runId),
  })
  const docQuery = useQuery({
    queryKey: ['reports', 'run', runId, 'document'],
    queryFn: () => reportRunApi.document(runId),
  })
  const people = useQuery({
    queryKey: ['reports', 'recipients'],
    queryFn: () => reportRunApi.recipients(),
    enabled: submitOpen,
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['reports'] })

  const action = (fn: () => Promise<unknown>, message: string) => ({
    onSuccess: () => { toast.success(message); setReason(''); setReasonOpen(null); setSubmitOpen(false); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Action failed'),
    mutationFn: fn,
  })

  const verify = useMutation(action(() => reportRunApi.verify(runId), 'Report verified'))
  const returnForRevision = useMutation(action(() => reportRunApi.returnForRevision(runId, reason), 'Report returned'))
  const submit = useMutation(action(() => reportRunApi.submit(runId, recipients), 'Report submitted to management'))
  const acknowledge = useMutation(action(() => reportRunApi.acknowledge(runId), 'Report acknowledged'))
  const reject = useMutation(action(() => reportRunApi.reject(runId, reason), 'Report rejected'))

  const printReport = () => {
    const style = document.createElement('style')
    style.id = 'report-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .report-print, .report-print * { visibility: visible !important; }
        .report-print { position: absolute !important; left: 0; top: 0; width: 100%; }
        @page { margin: 12mm; }
      }
    `
    window.document.head.appendChild(style)
    window.print()
    window.setTimeout(() => window.document.getElementById('report-print-style')?.remove(), 1000)
  }

  const exportCsv = async () => {
    try {
      const blob = await reportRunApi.exportCsv(runId)
      saveBlob(blob, `${data?.reference ?? 'report'}.csv`)
    } catch {
      toast.error('Could not export CSV')
    }
  }

  const exportPdf = () => {
    if (!docQuery.data?.data) return
    downloadReportPdf(docQuery.data.data, data?.reference ?? 'report')
  }
  const exportImage = async () => {
    if (!docQuery.data?.data) return
    try {
      await downloadReportImage(docQuery.data.data, data?.reference ?? 'report')
      toast.success('Report image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }

  if (run.isLoading || docQuery.isLoading) return <LoadingState rows={5} />
  if (run.isError || !run.data) return <ErrorState error={run.error} onRetry={() => run.refetch()} />

  const data = run.data.data
  const doc = docQuery.data?.data
  const isRecipient = (data.submissions ?? []).some((submission) => submission.recipient_id === userId && submission.status === 'pending')

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title={data.reference} description={`${data.report_name} · ${data.branch_name}`}>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={data.status} />
          <Badge variant="outline" className="font-mono text-[10px]">Rev #{data.revision}</Badge>
          <Button variant="outline" size="sm" onClick={() => navigate('/reports')}><ArrowLeft className="h-4 w-4" /> Reports</Button>
          <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
          <Button variant="outline" size="sm" onClick={exportPdf}><FileText className="h-4 w-4" /> PDF</Button>
          <Button variant="outline" size="sm" onClick={() => void exportImage()}><ImageIcon className="h-4 w-4" /> Image</Button>
          <Button variant="outline" size="sm" onClick={() => void exportCsv()}><Download className="h-4 w-4" /> CSV</Button>
        </div>
      </PageHeader>

      <Card>
        <CardContent className="flex flex-wrap gap-x-6 gap-y-2 pt-4 font-mono text-[11px] text-muted-foreground">
          <span>Prepared by <strong className="text-foreground">{data.generated_by_name ?? '—'}</strong></span>
          <span>Position <strong className="text-foreground">{data.generated_by_position ?? '—'}</strong></span>
          <span>Period <strong className="text-foreground">{data.period_from} → {data.period_to}</strong></span>
          <span>Generated <strong className="text-foreground">{formatDateTime(data.created_at ?? '')}</strong></span>
          <span className="break-all">Hash <strong className="text-foreground">{data.audit_hash}</strong></span>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-wrap gap-2 pt-4">
          {can('report.verify') && data.status === 'generated' && (
            <Button size="sm" onClick={() => verify.mutate()} loading={verify.isPending}><Check className="h-4 w-4" /> Verify</Button>
          )}
          {can('report.verify') && ['generated', 'verified'].includes(data.status) && (
            <Button variant="outline" size="sm" onClick={() => setReasonOpen('return')}><RotateCcw className="h-4 w-4" /> Return for revision</Button>
          )}
          {can('report.submit') && ['verified', 'final'].includes(data.status) && (
            <Button size="sm" onClick={() => setSubmitOpen(true)}><Send className="h-4 w-4" /> Submit to management</Button>
          )}
          {isRecipient && (
            <>
              <Button size="sm" onClick={() => acknowledge.mutate()} loading={acknowledge.isPending}><Check className="h-4 w-4" /> Acknowledge</Button>
              <Button variant="outline" size="sm" onClick={() => setReasonOpen('reject')}><X className="h-4 w-4" /> Reject</Button>
            </>
          )}
          {data.status === 'rejected' && can('report.generate') && (
            <Button variant="outline" size="sm" onClick={() => navigate(`/reports?revision_of=${data.id}`)}>Create revision</Button>
          )}
        </CardContent>
      </Card>

      {doc && <ReportDocumentView document={doc} reference={data.reference} auditHash={data.audit_hash} />}

      <Dialog open={reasonOpen !== null} onOpenChange={(open) => !open && setReasonOpen(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{reasonOpen === 'reject' ? 'Reject report' : 'Return for revision'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label>Reason</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain what needs to change" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReasonOpen(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={!reason.trim()}
              loading={reasonOpen === 'reject' ? reject.isPending : returnForRevision.isPending}
              onClick={() => reasonOpen === 'reject' ? reject.mutate() : returnForRevision.mutate()}
            >
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Submit to management</DialogTitle></DialogHeader>
          <div className="space-y-2">
            {(people.data?.data ?? []).map((person) => (
              <label
                key={person.id}
                className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-sm ${recipients.includes(person.id) ? 'border-primary bg-primary/10' : 'border-border'}`}
              >
                <input
                  type="checkbox"
                  checked={recipients.includes(person.id)}
                  onChange={() => setRecipients((prev) => prev.includes(person.id) ? prev.filter((x) => x !== person.id) : [...prev, person.id])}
                  className="accent-primary"
                />
                <span className="font-medium">{person.name}</span>
                <span className="font-mono text-[10px] text-muted-foreground">{person.position}</span>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSubmitOpen(false)}>Cancel</Button>
            <Button disabled={recipients.length === 0} loading={submit.isPending} onClick={() => submit.mutate()}>
              Submit report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
