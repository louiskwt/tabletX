import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { expect, test, type Browser, type Page } from '@playwright/test'

function roomUrl(role: 'student' | 'tutor', room: string) {
  const params = new URLSearchParams({
    session: room,
    exercise: '1',
    role,
    name: role === 'tutor' ? 'Tutor' : 'Ada',
    user: role === 'tutor' ? 'tutor1' : 'student1',
  })
  return `/?${params.toString()}`
}

async function openRole(browser: Browser, role: 'student' | 'tutor', room: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await page.goto(roomUrl(role, room))
  await expect(page.getByTestId('canvas-stage')).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('connection-status')).toHaveText('live', { timeout: 15_000 })
  return { context, page }
}

async function twoPagePdf(): Promise<string> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const first = pdf.addPage([320, 480])
  first.drawText('Page one', { x: 40, y: 440, size: 18, font })
  const second = pdf.addPage([320, 480])
  second.drawText('Page two', { x: 40, y: 440, size: 18, font })
  const dir = mkdtempSync(join(tmpdir(), 'tabletx-'))
  const file = join(dir, 'worksheet.pdf')
  writeFileSync(file, await pdf.save())
  return file
}

async function drawLine(page: Page) {
  const stage = page.getByTestId('canvas-stage')
  const box = await stage.boundingBox()
  if (!box) throw new Error('Canvas stage has no box')
  await page.mouse.move(box.x + 180, box.y + 220)
  await page.mouse.down()
  await page.mouse.move(box.x + 460, box.y + 340, { steps: 12 })
  await page.mouse.up()
}

test('a student stroke appears for the tutor', async ({ browser }) => {
  const room = `e2e${Date.now().toString(36)}`
  const student = await openRole(browser, 'student', room)
  const tutor = await openRole(browser, 'tutor', room)
  try {
    await drawLine(student.page)
    await expect(student.page.getByTestId('stroke-count')).toHaveText('1')
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('1', { timeout: 10_000 })
  } finally {
    await student.context.close()
    await tutor.context.close()
  }
})

test('strokes drawn offline sync after reconnect', async ({ browser }) => {
  const room = `e2eoff${Date.now().toString(36)}`
  const student = await openRole(browser, 'student', room)
  const tutor = await openRole(browser, 'tutor', room)
  try {
    await student.page.evaluate(() => window.__tabletx?.disconnect())
    await expect(student.page.getByTestId('connection-status')).toHaveText('offline')
    await drawLine(student.page)
    await expect(student.page.getByTestId('stroke-count')).toHaveText('1')
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('0')
    await student.page.evaluate(() => window.__tabletx?.connect())
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('1', { timeout: 15_000 })
  } finally {
    await student.context.close()
    await tutor.context.close()
  }
})

test('eraser follows authorship', async ({ browser }) => {
  const room = `e2eerase${Date.now().toString(36)}`
  const student = await openRole(browser, 'student', room)
  const tutor = await openRole(browser, 'tutor', room)
  try {
    await drawLine(student.page)
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('1')
    await student.page.getByTestId('tool-eraser').click()
    await drawLine(student.page)
    await expect(student.page.getByTestId('stroke-count')).toHaveText('0')
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('0')

    await tutor.page.getByTestId('tool-pen').click()
    await drawLine(tutor.page)
    await expect(student.page.getByTestId('stroke-count')).toHaveText('1')
    await drawLine(student.page)
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('1')
    await tutor.page.getByTestId('tool-eraser').click()
    await drawLine(tutor.page)
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('0')
    await expect(student.page.getByTestId('stroke-count')).toHaveText('0')
  } finally {
    await student.context.close()
    await tutor.context.close()
  }
})

test('an imported PDF is shared, page 2 keeps its ink, and export downloads', async ({ browser }) => {
  const room = `e2epdf${Date.now().toString(36)}`
  const file = await twoPagePdf()
  const student = await openRole(browser, 'student', room)
  const tutor = await openRole(browser, 'tutor', room)
  try {
    await student.page.getByTestId('import-pdf').setInputFiles(file)
    await expect(student.page.getByTestId('page-label')).toHaveText('1/2', { timeout: 15_000 })
    await expect(tutor.page.getByTestId('page-label')).toHaveText('1/2', { timeout: 15_000 })
    await student.page.getByTestId('page-next').click()
    await expect(student.page.getByTestId('page-label')).toHaveText('2/2')
    await expect(tutor.page.getByTestId('page-label')).toHaveText('2/2')
    await student.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))))
    await drawLine(student.page)
    await expect(student.page.getByTestId('stroke-count')).toHaveText('1')
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('1', { timeout: 10_000 })
    await tutor.page.getByTestId('page-prev').click()
    await expect(tutor.page.getByTestId('page-label')).toHaveText('1/2')
    await expect(student.page.getByTestId('page-label')).toHaveText('1/2')
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('0')
    await expect(student.page.getByTestId('stroke-count')).toHaveText('0')

    const downloadPromise = student.page.waitForEvent('download')
    await student.page.getByTestId('export-pdf').click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe(`session-${room}-exercise-1.pdf`)
    const saved = await download.path()
    if (!saved) throw new Error('Export did not produce a file')
    const exported = await PDFDocument.load(readFileSync(saved))
    expect(exported.getPageCount()).toBe(2)
  } finally {
    await student.context.close()
    await tutor.context.close()
  }
})

test('importing a PDF clears earlier marks after offering an export', async ({ browser }) => {
  const room = `e2eclear${Date.now().toString(36)}`
  const file = await twoPagePdf()
  const student = await openRole(browser, 'student', room)
  const tutor = await openRole(browser, 'tutor', room)
  try {
    await drawLine(student.page)
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('1', { timeout: 10_000 })
    await student.page.getByTestId('import-pdf').setInputFiles(file)
    await expect(student.page.getByTestId('fresh-dialog')).toBeVisible()
    await student.page.getByTestId('fresh-clear').click()
    await expect(student.page.getByTestId('page-label')).toHaveText('1/2', { timeout: 15_000 })
    await expect(student.page.getByTestId('stroke-count')).toHaveText('0')
    await expect(tutor.page.getByTestId('page-label')).toHaveText('1/2', { timeout: 15_000 })
    await expect(tutor.page.getByTestId('stroke-count')).toHaveText('0')
  } finally {
    await student.context.close()
    await tutor.context.close()
  }
})
