/**
 * convert-old-pos.js
 * Converts the old POS export Excel file into the batch import template format.
 *
 * Usage:
 *   node convert-old-pos.js "old-export.xlsx"
 *
 * Output:
 *   <filename>-converted.xlsx  (in the same folder)
 *   Plus a "Warnings" sheet listing any rows that need manual review.
 */

// Use xlsx from client/node_modules if not installed at root
let XLSX
try {
  XLSX = require('xlsx')
} catch {
  try {
    XLSX = require('./client/node_modules/xlsx')
  } catch {
    console.error('Could not find the xlsx package.')
    console.error('Run this command first:  cd client && npm install')
    process.exit(1)
  }
}

const fs            = require('fs')
const path          = require('path')
const { createClient } = require('@supabase/supabase-js')

// ── Load Supabase credentials from server/.env ────────────────────────────────

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return {}
  return fs.readFileSync(filePath, 'utf8')
    .split('\n')
    .reduce((acc, line) => {
      const match = line.match(/^\s*([\w]+)\s*=\s*(.*)$/)
      if (match) acc[match[1].trim()] = match[2].trim()
      return acc
    }, {})
}

const env            = loadEnv(path.join(__dirname, 'server/.env'))
const SUPABASE_URL   = env.SUPABASE_URL
const SUPABASE_KEY   = env.SUPABASE_SERVICE_ROLE_KEY

// ── Fetch service catalog ─────────────────────────────────────────────────────

async function fetchServiceCatalog() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.log('  Supabase credentials not found — prices will be split evenly.')
    return []
  }
  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)
    const { data, error } = await supabase
      .from('service_catalog')
      .select('name, price')
      .eq('is_active', true)
    if (error) throw error
    console.log(`  Loaded ${data.length} services from catalog.`)
    return data
  } catch (err) {
    console.log(`  Could not load service catalog (${err.message}) — prices will be split evenly.`)
    return []
  }
}

// Match a service name against the catalog (case-insensitive, partial match)
function lookupPrice(serviceName, catalog) {
  if (!catalog.length) return null
  const needle = serviceName.toLowerCase().trim()

  // 1. Exact match
  let match = catalog.find(s => s.name.toLowerCase() === needle)
  if (match) return match.price

  // 2. Catalog name is contained in the extracted service name
  match = catalog.find(s => needle.includes(s.name.toLowerCase()))
  if (match) return match.price

  // 3. Extracted service name is contained in catalog name
  match = catalog.find(s => s.name.toLowerCase().includes(needle))
  if (match) return match.price

  return null
}

// ── Input ─────────────────────────────────────────────────────────────────────

const inputFile = process.argv[2]
if (!inputFile) {
  console.error('Usage: node convert-old-pos.js "old-export.xlsx"')
  process.exit(1)
}
if (!fs.existsSync(inputFile)) {
  console.error(`File not found: ${inputFile}`)
  process.exit(1)
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// Find a column value case-insensitively
function col(row, ...names) {
  for (const name of names) {
    const key = Object.keys(row).find(k => k.trim().toLowerCase() === name.toLowerCase())
    if (key !== undefined) return String(row[key] ?? '').trim()
  }
  return ''
}

function colNum(row, ...names) {
  const v = parseFloat(col(row, ...names))
  return isNaN(v) ? 0 : v
}

// Parse "CECE, Kate (Chi), Van (Vina)" → ["CECE", "Kate (Chi)", "Van (Vina)"]
// Splits on ", " only when not inside parentheses
function parseTechs(staffStr) {
  const s = String(staffStr || '').trim()
  if (!s || s === '—' || s === '-') return []

  const techs = []
  let current = ''
  let depth = 0

  for (const ch of s) {
    if (ch === '(') depth++
    else if (ch === ')') depth--

    if (ch === ',' && depth === 0) {
      if (current.trim()) techs.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim()) techs.push(current.trim())
  return techs
}

// Extract service name and tech from "Bio Gel Refill (CECE)" or "Pedicure (Kate (Chi))"
// Uses the known tech list so it can match "Kate (Chi)" correctly
function extractServiceTech(serviceStr, knownTechs) {
  const s = serviceStr.trim()

  // Try known techs longest-first to avoid partial matches
  const sorted = [...knownTechs].sort((a, b) => b.length - a.length)
  for (const tech of sorted) {
    if (s.endsWith(`(${tech})`)) {
      return {
        serviceName: s.slice(0, -(tech.length + 2)).trim(),
        techName: tech,
      }
    }
  }

  // Fallback: pull out the last parenthetical as tech name
  const match = s.match(/^(.*?)\s*\(([^()]+(?:\([^()]*\)[^()]*)*)\)\s*$/)
  if (match) {
    return { serviceName: match[1].trim(), techName: match[2].trim() }
  }

  return { serviceName: s, techName: '' }
}

// Parse "cash:$73.51 | debit:$12.94" or just "credit" into payment buckets
function parsePayment(payStr, totalCollected) {
  const result = { cash: 0, credit: 0, debit: 0, gift_card: 0 }
  const s = String(payStr || '').trim().toLowerCase()
  if (!s) return result

  // Simple single-method
  if (s === 'cash')   { result.cash   = totalCollected; return result }
  if (s === 'credit') { result.credit = totalCollected; return result }
  if (s === 'debit')  { result.debit  = totalCollected; return result }

  // Split payments: "cash:$73.51 | debit:$12.94"
  const parts = s.split('|')
  for (const part of parts) {
    const match = part.match(/([\w]+)\s*:\s*\$?([\d.]+)/)
    if (!match) continue
    const method = match[1].trim()
    const amount = parseFloat(match[2])
    if      (method.includes('cash'))   result.cash     += amount
    else if (method.includes('credit')) result.credit   += amount
    else if (method.includes('debit'))  result.debit    += amount
    else if (method.includes('gift'))   result.gift_card += amount
  }

  return result
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {

console.log(`\nFetching service catalog from Supabase…`)
const catalog = await fetchServiceCatalog()

console.log(`\nReading: ${inputFile}`)
const wb = XLSX.readFile(inputFile)

const outputRows = []
const warnings   = []
let slipNum      = 1
let totalOk      = 0
let totalSkipped = 0

for (const sheetName of wb.SheetNames) {
  console.log(`  Sheet: ${sheetName}`)

  const ws   = wb.Sheets[sheetName]
  const rows = XLSX.utils.sheet_to_json(ws, { defval: '' })

  // Print column names from the first data row so mismatches are visible
  if (rows.length > 0) {
    console.log(`  Columns found: ${Object.keys(rows[0]).join(' | ')}`)
  } else {
    console.log(`  (no rows found in this sheet)`)
    continue
  }

  for (const row of rows) {
    const client = col(row, 'Client')

    // Skip total/summary/empty rows
    if (!client || client.toUpperCase().startsWith('TOTAL')) continue

    const servicesRaw    = col(row,    'Services')
    const staffRaw       = col(row,    'Staff')
    const subtotal       = colNum(row, 'Subtotal ($)', 'Subtotal')
    const discount       = Math.abs(colNum(row, 'Discount ($)', 'Discount'))
    const discountReason = col(row,    'Discount Type', 'Discount Reason')
    const totalCollected = colNum(row, 'Total Collected ($)', 'Total Collected')
    const payStr         = col(row,    'Payment')
    const tipAmount      = colNum(row, 'Tip ($)', 'Tip')
    const tipType        = col(row,    'Tip Type').toLowerCase()

    // Parse services
    const knownTechs = parseTechs(staffRaw)
    const serviceParts = servicesRaw
      .split(';')
      .map(s => s.trim())
      .filter(Boolean)

    if (serviceParts.length === 0) {
      warnings.push(`Slip ${slipNum} (${client}): could not find any services — row skipped`)
      totalSkipped++
      slipNum++
      continue
    }

    const services = serviceParts.map(s => extractServiceTech(s, knownTechs))

    // Warn if any tech name couldn't be extracted
    services.forEach(({ serviceName, techName }) => {
      if (!techName) {
        warnings.push(`Slip ${slipNum} (${client}): could not find tech for "${serviceName}" — fill in Tech Name manually`)
      }
    })

    // Payment
    const payment = parsePayment(payStr, totalCollected)

    // Tips — all on the first tech's row
    const cashTip = tipType.includes('cash') ? tipAmount : 0
    const cardTip = tipType.includes('card') ? tipAmount : 0

    // Price — look up from catalog, fall back to even split
    const prices = services.map(({ serviceName }) => lookupPrice(serviceName, catalog))
    const allMatched = prices.every(p => p !== null)
    const resolvedPrices = prices.map((p, i) => {
      if (p !== null) return p
      // Even split only for unmatched services
      return parseFloat((subtotal / services.length).toFixed(2))
    })

    if (services.length > 1) {
      const unmatched = services.filter((_, i) => prices[i] === null).map(s => s.serviceName)
      if (unmatched.length > 0) {
        warnings.push(
          `Slip ${slipNum} (${client}): could not find catalog price for: ${unmatched.join(', ')} — price split evenly. Verify before importing.`
        )
      }
    }

    // Write one row per service
    services.forEach(({ serviceName, techName }, i) => {
      const isFirst = i === 0
      outputRows.push({
        'Slip #':             slipNum,
        'Client Name':        isFirst ? client        : '',
        'Tech Name':          techName,
        'Service Name':       serviceName,
        'Price':              resolvedPrices[i],
        'Cash Tip':           isFirst ? cashTip       : 0,
        'Card Tip':           isFirst ? cardTip        : 0,
        'Cash Payment':       isFirst ? payment.cash      : 0,
        'Credit Payment':     isFirst ? payment.credit    : 0,
        'Debit Payment':      isFirst ? payment.debit     : 0,
        'Gift Card Payment':  isFirst ? payment.gift_card : 0,
        'Discount Amount':    isFirst ? discount          : 0,
        'Discount Reason':    isFirst ? discountReason    : '',
        'Notes':              '',
      })
    })

    totalOk++
    slipNum++
  }
}

// ── Write output ───────────────────────────────────────────────────────────────

if (outputRows.length === 0) {
  console.error('\nNo rows were converted. Check that the column names match the expected format.')
  process.exit(1)
}

const inputBase  = path.basename(inputFile, path.extname(inputFile))
const outputFile = path.join(path.dirname(inputFile), `${inputBase}-converted.xlsx`)

const outWb = XLSX.utils.book_new()

// Data sheet
const outWs = XLSX.utils.json_to_sheet(outputRows)
outWs['!cols'] = Object.keys(outputRows[0]).map(() => ({ wch: 22 }))
XLSX.utils.book_append_sheet(outWb, outWs, 'Batch Import')

// Warnings sheet
if (warnings.length > 0) {
  const warnWs = XLSX.utils.aoa_to_sheet([
    ['Warnings — review these before importing'],
    [''],
    ...warnings.map(w => [w]),
  ])
  warnWs['!cols'] = [{ wch: 120 }]
  XLSX.utils.book_append_sheet(outWb, warnWs, 'Warnings')
}

XLSX.writeFile(outWb, outputFile)

console.log(`\nDone!`)
console.log(`  Converted:  ${totalOk} transactions → ${outputRows.length} rows`)
console.log(`  Skipped:    ${totalSkipped}`)
console.log(`  Warnings:   ${warnings.length} (see the Warnings sheet)`)
console.log(`  Output:     ${outputFile}`)
if (warnings.length > 0) {
  console.log(`\n  Open the Warnings sheet and fix any flagged rows before uploading.`)
}

} // end main()

main().catch(err => { console.error(err); process.exit(1) })
