import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist'
import { PDF_WORLD_SCALE, type PageBox } from './pdfCoordinates.ts'
import { worksheetKey } from './worksheetFile.ts'

const documents = new Map<string, Promise<PDFDocumentProxy>>()
const tasks = new Map<string, PDFDocumentLoadingTask>()
let pdfjsReady: Promise<typeof import('pdfjs-dist')> | null = null

function loadPdfjs() {
  if (!pdfjsReady) {
    pdfjsReady = Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(
      ([pdfjs, worker]) => {
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default
        return pdfjs
      },
    )
  }
  return pdfjsReady
}

function loadDocument(data: Uint8Array): Promise<PDFDocumentProxy> {
  const key = worksheetKey(data)
  const cached = documents.get(key)
  if (cached) return cached
  for (const existingKey of documents.keys()) {
    if (existingKey === key) continue
    documents.delete(existingKey)
    const task = tasks.get(existingKey)
    tasks.delete(existingKey)
    void task?.destroy().catch(() => undefined)
  }
  const copy = data.slice()
  const loading = loadPdfjs()
    .then((pdfjs) => {
      const task = pdfjs.getDocument({ data: copy })
      tasks.set(key, task)
      return task.promise
    })
    .catch((error: unknown) => {
      documents.delete(key)
      tasks.delete(key)
      throw error
    })
  documents.set(key, loading)
  return loading
}

export async function readPdfPageBoxes(data: Uint8Array): Promise<PageBox[]> {
  const pdf = await loadDocument(data)
  const boxes: PageBox[] = []
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const viewport = page.getViewport({ scale: 1 })
    boxes.push({ width: viewport.width, height: viewport.height })
  }
  return boxes
}

export async function renderPdfPage(data: Uint8Array, pageNumber: number): Promise<HTMLCanvasElement> {
  const pdf = await loadDocument(data)
  const safePage = Math.min(Math.max(1, pageNumber), pdf.numPages)
  const page = await pdf.getPage(safePage)
  const viewport = page.getViewport({ scale: PDF_WORLD_SCALE })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not create a canvas for the PDF page')
  await page.render({ canvas, canvasContext: context, viewport }).promise
  return canvas
}
