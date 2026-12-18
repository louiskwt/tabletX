import { useEffect, useState } from 'react'
import { readPdfPageBoxes, renderPdfPage } from '../lib/pdfBackground.ts'
import type { PageBox } from '../lib/pdfCoordinates.ts'
import { worksheetKey } from '../lib/worksheetFile.ts'

export function useWorksheetBitmap(
  source: { bytes: Uint8Array | null; imageUrl?: string },
  page: number,
  onLayout: (boxes: PageBox[]) => void,
) {
  const [bitmap, setBitmap] = useState<CanvasImageSource | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const key = source.bytes ? worksheetKey(source.bytes) : ''
  const loading = key !== '' && settledKey !== key

  useEffect(() => {
    let cancelled = false
    const bytes = source.bytes
    if (!bytes) {
      return () => {
        cancelled = true
      }
    }
    void (async () => {
      try {
        const boxes = await readPdfPageBoxes(bytes)
        if (cancelled) return
        onLayout(boxes)
        const canvas = await renderPdfPage(bytes, page)
        if (cancelled) return
        setBitmap(canvas)
        setError(null)
        setSettledKey(key)
      } catch {
        if (cancelled) return
        setBitmap(null)
        setError('Could not load the PDF worksheet.')
        setSettledKey(key)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [source.bytes, key, page, source.imageUrl, onLayout])

  useEffect(() => {
    if (key || !source.imageUrl) return
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      if (cancelled) return
      setBitmap(image)
      setError(null)
    }
    image.onerror = () => {
      if (cancelled) return
      setBitmap(null)
      setError('Could not load the worksheet image.')
    }
    image.src = source.imageUrl
    return () => {
      cancelled = true
    }
  }, [key, source.imageUrl])

  const active = Boolean(source.bytes) || Boolean(source.imageUrl)
  return {
    bitmap: active ? bitmap : null,
    error: active ? error : null,
    loading,
  }
}
