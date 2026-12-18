export const PDF_BYTE_LIMIT = 20 * 1024 * 1024

export function worksheetKey(data: Uint8Array): string {
  let hash = data.length >>> 0
  const step = Math.max(1, Math.floor(data.length / 64))
  for (let index = 0; index < data.length; index += step) {
    hash = Math.imul(hash, 33) + data[index]
  }
  return `${data.length}:${hash >>> 0}`
}

export function pdfRejection(name: string, bytes: Uint8Array): string | null {
  if (bytes.byteLength === 0) return 'That PDF is empty.'
  if (bytes.byteLength > PDF_BYTE_LIMIT) return 'PDF must be 20MB or smaller.'
  if (!name.toLowerCase().endsWith('.pdf')) return 'Choose a PDF file.'
  const header = String.fromCharCode(...bytes.subarray(0, 5))
  if (header !== '%PDF-') return 'That file is not a PDF.'
  return null
}

export function fileNameFromUrl(url: string): string {
  try {
    const last = new URL(url, 'http://localhost').pathname.split('/').pop() ?? ''
    if (last.toLowerCase().endsWith('.pdf')) return last
  } catch {
    // A relative or odd URL still gets a default name.
  }
  return 'worksheet.pdf'
}
