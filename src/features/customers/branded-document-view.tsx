import { useEffect, useState } from 'react'
import {
  renderBrandedDocumentPages,
  type BrandedDocumentData,
  type BrandedDocumentMeta,
} from '@/lib/branded-document'
import { useBusinessDocumentMeta } from './branded-document-adapters'
import { cn } from '@/lib/utils'

/** On-screen and printable preview of the shared branded document template. */
export function BrandedDocumentView({
  doc,
  meta,
  printClassName,
}: {
  doc: BrandedDocumentData
  meta?: BrandedDocumentMeta
  printClassName?: 'invoice-print' | 'receipt-print'
}) {
  const contextMeta = useBusinessDocumentMeta()
  const [images, setImages] = useState<string[]>([])

  const docKey = JSON.stringify(doc)
  const metaKey = JSON.stringify({ ...contextMeta, ...meta })

  useEffect(() => {
    let cancelled = false
    const parsedDoc = JSON.parse(docKey) as BrandedDocumentData
    const parsedMeta = JSON.parse(metaKey) as BrandedDocumentMeta
    void renderBrandedDocumentPages(parsedDoc, parsedMeta).then((pages) => {
      if (!cancelled) setImages(pages.map((canvas) => canvas.toDataURL('image/png')))
    })
    return () => { cancelled = true }
  }, [docKey, metaKey])

  return (
    <div className={cn('mx-auto max-w-[640px] space-y-4', printClassName)}>
      {images.map((src, i) => (
        <img
          key={i}
          src={src}
          alt={`${doc.title} page ${i + 1}`}
          className="w-full rounded-lg border border-border bg-white shadow-sm"
        />
      ))}
    </div>
  )
}
