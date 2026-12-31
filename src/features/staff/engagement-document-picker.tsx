import { useEffect, useRef, useState } from 'react'
import { ExternalLink, FileSpreadsheet, FileText, Image as ImageIcon, Paperclip, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { EngagementDocument } from '@/lib/api/endpoints/staff'
import { cn } from '@/lib/utils'

export const ENGAGEMENT_ACCEPT = 'image/*,.pdf,.xls,.xlsx,.csv'
const MAX_FILES = 5
const MAX_BYTES = 10 * 1024 * 1024

function isImage(mime?: string | null, name = ''): boolean {
  return (mime ?? '').startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(name)
}
function isExcel(mime?: string | null, name = ''): boolean {
  return /\.(xls|xlsx|csv)$/i.test(name) || /spreadsheet|excel|csv/i.test(mime ?? '')
}
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function FileIcon({ mime, name }: { mime?: string | null; name: string }) {
  if (isImage(mime, name)) return <ImageIcon className="h-4 w-4 text-info" />
  if (isExcel(mime, name)) return <FileSpreadsheet className="h-4 w-4 text-success" />
  return <FileText className="h-4 w-4 text-destructive" />
}

/** Multi-file picker for engagement documents (images, PDF, Excel) with inline preview. */
export function EngagementDocumentPicker({
  files,
  onChange,
  max = MAX_FILES,
}: {
  files: File[]
  onChange: (files: File[]) => void
  max?: number
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [urls, setUrls] = useState<string[]>([])

  useEffect(() => {
    const next = files.map((file) => URL.createObjectURL(file))
    setUrls(next)
    return () => next.forEach((url) => URL.revokeObjectURL(url))
  }, [files])

  const addFiles = (picked: FileList | null) => {
    if (!picked) return
    const valid = Array.from(picked).filter((f) => f.size <= MAX_BYTES)
    if (valid.length !== picked.length) {
      window.alert('Each document must be 10MB or smaller.')
    }
    onChange([...files, ...valid].slice(0, max))
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept={ENGAGEMENT_ACCEPT}
          multiple
          className="hidden"
          onChange={(e) => addFiles(e.target.files)}
        />
        <Button type="button" variant="outline" size="sm" disabled={files.length >= max} onClick={() => inputRef.current?.click()}>
          <Paperclip className="h-3.5 w-3.5" /> Attach document
        </Button>
        <span className="font-mono text-[10px] text-muted-foreground">
          Image, PDF or Excel · up to {max} files (10MB each)
        </span>
      </div>

      {files.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {files.map((file, index) => (
            <div key={`${file.name}-${index}`} className="flex max-w-64 items-center gap-2 rounded-lg border border-border/70 bg-surface-sunken/50 px-2 py-1.5">
              {isImage(file.type, file.name) && urls[index] ? (
                <a href={urls[index]} target="_blank" rel="noreferrer" title="Preview image">
                  <img src={urls[index]} alt={file.name} className="h-9 w-9 rounded object-cover ring-1 ring-border" />
                </a>
              ) : (
                <a
                  href={urls[index]}
                  target="_blank"
                  rel="noreferrer"
                  title="Preview document"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded bg-background ring-1 ring-border"
                >
                  <FileIcon mime={file.type} name={file.name} />
                </a>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium" title={file.name}>{file.name}</p>
                <div className="flex items-center gap-1.5 font-mono text-[9px] text-muted-foreground">
                  <span>{formatSize(file.size)}</span>
                  <a href={urls[index]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-primary hover:underline">
                    <ExternalLink className="h-2.5 w-2.5" /> Preview
                  </a>
                </div>
              </div>
              <button
                type="button"
                aria-label={`Remove ${file.name}`}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Saved engagement documents with inline image/PDF/Excel previews. */
export function EngagementDocumentList({ documents, className }: { documents?: EngagementDocument[]; className?: string }) {
  if (! documents?.length) return null
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)}>
      {documents.map((doc) => (
        <a
          key={doc.id}
          href={doc.url ?? doc.path}
          target="_blank"
          rel="noreferrer"
          title={`Open ${doc.original_name}`}
          className="inline-flex max-w-56 items-center gap-1.5 rounded-lg border border-border/70 bg-surface-sunken/60 px-2 py-1 text-[11px] hover:border-primary/50"
        >
          <FileIcon mime={doc.mime} name={doc.original_name} />
          <span className="truncate font-medium">{doc.original_name}</span>
          <span className="shrink-0 font-mono text-[9px] text-muted-foreground">{formatSize(doc.size)}</span>
          <ExternalLink className="h-3 w-3 shrink-0 text-primary" />
        </a>
      ))}
    </div>
  )
}
