import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { buildDailyCloseWorkbook, DAY_DETAIL_HEADERS, SLIP_HEADERS } from './dailyCloseExport.js'

const data = (over = {}) => ({
  date: '2026-12-04', slipCount: 3,
  revenue: { services: 210, tax: 27.3, surcharge: 0, tips: 30, total: 267.3 },
  recon: [
    { label: 'Cash', expected: 80, actual: 80, variance: 0 },
    { label: 'Credit', expected: 150, actual: 148, variance: -2 },
    { label: 'Debit', expected: 0, actual: 0, variance: 0 },
  ],
  reconTotal: { expected: 230, actual: 228, variance: -2 },
  cash: { tipsPaid: -10, expenses: -5, expenseNotes: 'Cleaning supplies', envelope: 65 },
  staff: [{ name: 'Lan', services: 120, cash_tips: 10, card_tips: 15 }, { name: 'Mai', services: 90, cash_tips: 0, card_tips: 5 }],
  staffTotal: { services: 210, cash_tips: 10, card_tips: 20 },
  notes: 'Busy day',
  dayDetail: ['DAY DETAIL', 210, 27.3, 20, 0, 267.3, 148, 0, 0, 0, 80, 228, -2],
  slipRows: [['2026-12-04', 'Ann', 'Lan', 'Gel', 70, 0, 9.1, 0, 79.1, 10, 89.1, 0, 89.1, 0, 0, 0, '', '']],
  ...over,
})

test('sheet 1 is set up for one US Letter portrait page', async () => {
  const wb = buildDailyCloseWorkbook(ExcelJS, data())
  const ws = wb.getWorksheet('Daily Close')
  assert.equal(ws.pageSetup.paperSize, 1)
  assert.equal(ws.pageSetup.orientation, 'portrait')
  assert.equal(ws.pageSetup.fitToPage, true)
  assert.equal(ws.pageSetup.fitToWidth, 1)
  assert.equal(ws.pageSetup.fitToHeight, 1)
  assert.ok(ws.pageSetup.margins.left <= 0.5 && ws.pageSetup.margins.right <= 0.5)
  assert.match(ws.pageSetup.printArea, /^A1:F\d+$/)
})

test('sheet 1 is six columns wide and no longer holds the Day Detail row', async () => {
  const wb = buildDailyCloseWorkbook(ExcelJS, data())
  const ws = wb.getWorksheet('Daily Close')
  assert.ok(ws.columnCount <= 6, `columns: ${ws.columnCount}`)
  let text = ''
  ws.eachRow(r => r.eachCell(c => { text += `${c.value}|` }))
  assert.ok(!text.includes('DAY DETAIL'))
  assert.ok(text.includes('REVENUE SUMMARY') && text.includes('PAYMENT RECONCILIATION') && text.includes('STAFF BREAKDOWN'))
})

test('Day Detail moved to the second tab, above the slip rows', async () => {
  const wb = buildDailyCloseWorkbook(ExcelJS, data())
  assert.deepEqual(wb.worksheets.map(w => w.name), ['Daily Close', 'Slip Detail'])
  const w2 = wb.getWorksheet('Slip Detail')
  const col1 = []
  w2.eachRow(r => col1.push(r.getCell(1).value))
  assert.ok(col1.includes('DAY DETAIL'))
  assert.ok(col1.indexOf('DAY DETAIL') < col1.indexOf('Date'), 'day detail above the slip table')
  assert.equal(w2.getRow(2).values.length - 1, DAY_DETAIL_HEADERS.length)
  assert.equal(w2.pageSetup.orientation, 'landscape')
  assert.equal(w2.pageSetup.fitToWidth, 1)
})

test('it survives a real write and read back, with the print setup intact', async () => {
  const wb = buildDailyCloseWorkbook(ExcelJS, data({ cash: { tipsPaid: 0, expenses: 0, expenseNotes: '', envelope: 80 }, notes: '' }))
  const buf = await wb.xlsx.writeBuffer()
  const back = new ExcelJS.Workbook()
  await back.xlsx.load(buf)
  const ws = back.getWorksheet('Daily Close')
  assert.equal(ws.pageSetup.paperSize, 1)
  assert.equal(ws.pageSetup.fitToHeight, 1)
  assert.equal(back.getWorksheet('Slip Detail').getRow(5).getCell(1).value, SLIP_HEADERS[0] === 'Date' ? 'Date' : SLIP_HEADERS[0])
})

test('surcharge column only appears when there is a surcharge', async () => {
  const none = buildDailyCloseWorkbook(ExcelJS, data()).getWorksheet('Daily Close')
  const some = buildDailyCloseWorkbook(ExcelJS, data({ revenue: { services: 210, tax: 27.3, surcharge: 4.5, tips: 30, total: 271.8 } })).getWorksheet('Daily Close')
  const header = ws => { let r; ws.eachRow(row => { if (row.getCell(1).value === 'REVENUE SUMMARY') r = row }); return r.values.filter(Boolean) }
  assert.ok(!header(none).includes('Surcharge / Disc.'))
  assert.ok(header(some).includes('Surcharge / Disc.'))
  assert.ok(some.columnCount <= 6)
})
