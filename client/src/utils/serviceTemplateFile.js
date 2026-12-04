import * as XLSX from 'xlsx'
import { buildTemplateSheets, buildExportSheets } from './serviceImport.mjs'

/** Download the service import template (Excel): How to use / Services / Categories. */
export function downloadServiceTemplate() {
  const t = buildTemplateSheets()
  const wb = XLSX.utils.book_new()
  const add = (rows, name, widths) => {
    const ws = XLSX.utils.aoa_to_sheet(rows)
    ws['!cols'] = widths.map(wch => ({ wch }))
    XLSX.utils.book_append_sheet(wb, ws, name)
  }
  add(t.readme, 'How to use', [90, 90])
  add(t.services, 'Services', [28, 16, 9, 13, 60, 28, 16, 15, 8, 14])
  add(t.categories, 'Categories', [18, 16, 26, 14, 28])
  XLSX.writeFile(wb, 'service_menu_template.xlsx')
}

/** Download the saved menu as an Excel backup (same layout as the template, so it can be imported again). */
export function exportServiceMenu(data, dateLabel = '') {
  const t = buildExportSheets(data)
  const wb = XLSX.utils.book_new()
  const add = (rows, name, widths) => {
    const ws = XLSX.utils.aoa_to_sheet(rows)
    ws['!cols'] = widths.map(wch => ({ wch }))
    XLSX.utils.book_append_sheet(wb, ws, name)
  }
  add(t.readme, 'How to use', [90, 90])
  add(t.services, 'Services', [28, 16, 9, 13, 60, 28, 16, 15, 8, 14])
  add(t.categories, 'Categories', [18, 16, 26, 14, 28])
  XLSX.writeFile(wb, `service_menu_backup${dateLabel ? `_${dateLabel}` : ''}.xlsx`)
  return t.services.length - 1
}

/** Read an uploaded workbook into the two row grids the parser wants. */
export async function readServiceWorkbook(file) {
  const wb = XLSX.read(await file.arrayBuffer())
  const grid = name => XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' })
  const services = wb.SheetNames.find(n => /^services?$/i.test(n.trim())) ?? wb.SheetNames.find(n => !/how|readme|categor/i.test(n)) ?? wb.SheetNames[0]
  const categories = wb.SheetNames.find(n => /categor/i.test(n))
  return { services: grid(services), categories: categories ? grid(categories) : null }
}
