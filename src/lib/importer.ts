import { supabase } from './supabase'

/* ---------------- Excel / CSV import (PDF Section 25) ---------------- */

export type Entity = 'buyers' | 'vendors' | 'items' | 'employees' | 'opening_stock'
export type Col = { key: string; label: string; required?: boolean; hint: string; example: string; date?: boolean }
export type RowResult = { row: number; status: 'ok' | 'skipped' | 'error'; message: string }

export const ENTITIES: { key: Entity; label: string; desc: string; roles: string[]; cols: Col[] }[] = [
  {
    key: 'buyers',
    label: 'Buyers',
    desc: 'Buyer master with one main contact. Same name already in the ERP is skipped.',
    roles: ['super_admin', 'director', 'sales_manager'],
    cols: [
      { key: 'legal_name', label: 'Buyer name', required: true, hint: 'Registered company name', example: 'Shree Fashion Retail Pvt Ltd' },
      { key: 'country', label: 'Country', required: true, hint: 'Country', example: 'India' },
      { key: 'address', label: 'Address', hint: 'Full address', example: 'Lower Parel, Mumbai 400013' },
      { key: 'website', label: 'Website', hint: '', example: 'www.shreefashion.in' },
      { key: 'currency', label: 'Currency', hint: 'INR, USD, EUR, GBP', example: 'INR' },
      { key: 'payment_terms', label: 'Payment terms', hint: '', example: '45 days from invoice' },
      { key: 'contact_name', label: 'Contact name', hint: 'Main contact person', example: 'Rajesh Mehta' },
      { key: 'contact_designation', label: 'Contact designation', hint: '', example: 'Sourcing Manager' },
      { key: 'contact_email', label: 'Contact email', hint: '', example: 'rajesh@shreefashion.in' },
      { key: 'contact_phone', label: 'Contact phone', hint: '', example: '9820012345' },
    ],
  },
  {
    key: 'vendors',
    label: 'Vendors',
    desc: 'Suppliers of fabric, trims, packing and services. Same name already in the ERP is skipped.',
    roles: ['super_admin', 'director', 'purchase_manager'],
    cols: [
      { key: 'name', label: 'Vendor name', required: true, hint: '', example: 'Arvind Mills Ltd' },
      { key: 'categories', label: 'Supplies', hint: 'fabric, trims, packing, service, other (comma separated)', example: 'fabric' },
      { key: 'gstin', label: 'GSTIN', hint: '', example: '24AAACA1234A1Z5' },
      { key: 'pan', label: 'PAN', hint: '', example: 'AAACA1234A' },
      { key: 'contact_person', label: 'Contact person', hint: '', example: 'Ramesh Patel' },
      { key: 'phone', label: 'Phone', hint: '', example: '9824012345' },
      { key: 'email', label: 'Email', hint: '', example: 'sales@arvindmills.test' },
      { key: 'address', label: 'Address', hint: '', example: 'Naroda Road' },
      { key: 'city', label: 'City', hint: '', example: 'Ahmedabad' },
      { key: 'state', label: 'State', hint: '', example: 'Gujarat' },
      { key: 'country', label: 'Country', hint: 'Blank = India', example: 'India' },
      { key: 'payment_terms', label: 'Payment terms', hint: '', example: '45 days from GRN' },
      { key: 'credit_days', label: 'Credit days', hint: 'Number', example: '45' },
      { key: 'bank_details', label: 'Bank details', hint: '', example: 'HDFC, A/c 50200012345678, IFSC HDFC0000001' },
    ],
  },
  {
    key: 'items',
    label: 'Items / materials',
    desc: 'Fabric, trims and packing items. Same name + specification already in the ERP is skipped.',
    roles: ['super_admin', 'director', 'purchase_manager', 'store_manager', 'merchandiser'],
    cols: [
      { key: 'name', label: 'Item name', required: true, hint: '', example: 'Cotton poplin 40s Navy' },
      { key: 'category', label: 'Category', required: true, hint: 'fabric, trims, packing, other', example: 'fabric' },
      { key: 'uom', label: 'UOM', required: true, hint: 'm, pcs, kg, cone, roll, set', example: 'm' },
      { key: 'specification', label: 'Specification', hint: 'Width, GSM, colour, size', example: '58" width, 110 GSM' },
      { key: 'hsn_code', label: 'HSN code', hint: '', example: '5208' },
      { key: 'gst_pct', label: 'GST %', hint: 'Blank = 5', example: '5' },
      { key: 'rate', label: 'Rate ₹', hint: 'Last purchase rate', example: '95' },
      { key: 'min_stock', label: 'Min stock', hint: 'Reorder alert below this', example: '500' },
      { key: 'reorder_qty', label: 'Reorder qty', hint: '', example: '2000' },
      { key: 'roll_tracked', label: 'Roll-wise?', hint: 'yes / no (fabric = yes by default)', example: 'yes' },
    ],
  },
  {
    key: 'opening_stock',
    label: 'Opening stock',
    desc: 'Stock already in the store when the ERP starts. Items must exist first. One row = one roll / batch.',
    roles: ['super_admin', 'director', 'store_manager'],
    cols: [
      { key: 'item_code', label: 'Item code', hint: 'ITM-2026-0001 (or leave blank and give item name)', example: '' },
      { key: 'item_name', label: 'Item name', hint: 'Exactly as in Items', example: 'Cotton poplin 40s Navy' },
      { key: 'qty', label: 'Qty', required: true, hint: 'In the item UOM', example: '1000' },
      { key: 'rate', label: 'Rate ₹', hint: 'Blank = item last rate', example: '95' },
      { key: 'warehouse', label: 'Warehouse', hint: 'Code, blank = MAIN', example: 'MAIN' },
      { key: 'roll_no', label: 'Roll no', hint: 'Fabric only', example: 'R-101' },
      { key: 'lot_no', label: 'Lot', hint: '', example: 'L-21' },
      { key: 'shade', label: 'Shade', hint: '', example: 'A' },
      { key: 'width', label: 'Width', hint: '', example: '58' },
      { key: 'gsm', label: 'GSM', hint: '', example: '110' },
      { key: 'order_no', label: 'Reserve for order', hint: 'ORD-2026-0002 or blank = free stock', example: '' },
    ],
  },
  {
    key: 'employees',
    label: 'Employees',
    desc: 'Employee master; salary / wage is saved in the confidential pay record.',
    roles: ['super_admin', 'director', 'hr_manager'],
    cols: [
      { key: 'full_name', label: 'Full name', required: true, hint: '', example: 'Rekha Devi' },
      { key: 'emp_code', label: 'Employee code', hint: 'Blank = auto EMP-0001', example: '' },
      { key: 'department', label: 'Department', hint: 'Blank = Production', example: 'Sewing' },
      { key: 'designation', label: 'Designation', hint: '', example: 'Tailor' },
      { key: 'emp_type', label: 'Type', hint: 'operator, helper, supervisor, staff, contract', example: 'operator' },
      { key: 'line', label: 'Line', hint: 'Line code or name, e.g. L1', example: 'L1' },
      { key: 'shift', label: 'Shift', hint: 'G, A, B', example: 'G' },
      { key: 'skill', label: 'Skill', hint: '', example: 'SNLS' },
      { key: 'skill_grade', label: 'Grade', hint: 'A, B, C', example: 'A' },
      { key: 'phone', label: 'Phone', hint: '', example: '9876543210' },
      { key: 'gender', label: 'Gender', hint: '', example: 'Female' },
      { key: 'doj', label: 'Date of joining', hint: 'dd-mm-yyyy', example: '15-01-2026', date: true },
      { key: 'monthly_salary', label: 'Monthly salary ₹', hint: 'Staff', example: '' },
      { key: 'daily_wage', label: 'Daily wage ₹', hint: 'Workers', example: '520' },
      { key: 'pf', label: 'PF', hint: 'yes / no', example: 'yes' },
      { key: 'esi', label: 'ESI', hint: 'yes / no', example: 'yes' },
    ],
  },
]

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** dd-mm-yyyy, dd/mm/yyyy, yyyy-mm-dd, Excel Date → yyyy-mm-dd */
export function toISODate(v: unknown): string {
  if (v == null || v === '') return ''
  if (v instanceof Date && !isNaN(v.getTime())) {
    const d = new Date(v.getTime() - v.getTimezoneOffset() * 60000)
    return d.toISOString().slice(0, 10)
  }
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000)
    return d.toISOString().slice(0, 10)
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/)
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  return s
}

function cellText(v: unknown): string {
  if (v == null) return ''
  if (v instanceof Date) return toISODate(v)
  return String(v).trim()
}

/** Simple CSV parser (quotes, commas, newlines inside quotes) */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let q = false
  const t = text.replace(/^﻿/, '')
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          cur += '"'
          i++
        } else q = false
      } else cur += c
    } else if (c === '"') q = true
    else if (c === ',') {
      row.push(cur)
      cur = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      row.push(cur)
      rows.push(row)
      row = []
      cur = ''
    } else cur += c
  }
  if (cur !== '' || row.length) {
    row.push(cur)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

/** Read an uploaded .xlsx / .csv into raw rows (first sheet) */
export async function readFile(file: File): Promise<unknown[][]> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.csv') || name.endsWith('.txt')) return parseCSV(await file.text())
  if (name.endsWith('.xlsx')) {
    const { default: readXlsxFile } = await import('read-excel-file/browser')
    const sheets = await readXlsxFile(file)
    return (sheets[0]?.data ?? []) as unknown[][]
  }
  throw new Error('Use an .xlsx (Excel) or .csv file. Old .xls files: open in Excel and “Save as” .xlsx first.')
}

/** Map the header row to our column keys (by label or key, ignoring case / spaces / *) */
export function mapRows(raw: unknown[][], cols: Col[]) {
  const headerIdx = raw.findIndex((r) => r.some((c) => cellText(c) !== ''))
  if (headerIdx < 0) throw new Error('The file is empty')
  const header = raw[headerIdx].map((c) => norm(cellText(c).replace(/\*/g, '')))
  const map = new Map<number, Col>()
  header.forEach((h, i) => {
    const c = cols.find((x) => norm(x.label) === h || norm(x.key) === h)
    if (c) map.set(i, c)
  })
  const missing = cols.filter((c) => c.required && ![...map.values()].includes(c)).map((c) => c.label)
  const unknown = raw[headerIdx].map((c) => cellText(c)).filter((h, i) => h && !map.has(i))
  const rows = raw
    .slice(headerIdx + 1)
    .filter((r) => r.some((c) => cellText(c) !== ''))
    .map((r) => {
      const o: Record<string, string> = {}
      map.forEach((c, i) => {
        o[c.key] = c.date ? toISODate(r[i]) : cellText(r[i])
      })
      return o
    })
  return { rows, missing, unknown, matched: [...map.values()] }
}

export async function runImport(entity: Entity, rows: Record<string, string>[], dry: boolean): Promise<RowResult[]> {
  const out: RowResult[] = []
  // 500 rows per call
  for (let i = 0; i < rows.length; i += 500) {
    const { data, error } = await supabase.rpc('import_rows', { p_entity: entity, p_rows: rows.slice(i, i + 500), p_dry: dry })
    if (error) throw new Error(error.message)
    for (const r of data as RowResult[]) out.push({ ...r, row: r.row + i })
  }
  return out
}

/** Excel template: header (bold, required marked *), hint row, one example row */
export async function downloadTemplate(entity: Entity) {
  const e = ENTITIES.find((x) => x.key === entity)!
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const header = e.cols.map((c) => ({ value: c.required ? `${c.label} *` : c.label, fontWeight: 'bold' as const, backgroundColor: '#E8EAF6' }))
  const example = e.cols.map((c) => c.example)
  await writeXlsxFile([header, example], {
    columns: e.cols.map((c) => ({ width: Math.max(14, c.label.length + 4, c.example.length + 2) })),
    stickyRowsCount: 1,
  }).toFile(`${entity}-import-template.xlsx`)
}

/** Error report CSV (original data + result) */
export function errorReportCSV(cols: Col[], rows: Record<string, string>[], results: RowResult[]) {
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const bad = results.filter((r) => r.status === 'error')
  const lines = [[...cols.map((c) => c.label), 'Error'].map(esc).join(',')]
  for (const r of bad) lines.push([...cols.map((c) => rows[r.row - 1]?.[c.key] ?? ''), r.message].map(esc).join(','))
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'import-errors.csv'
  a.click()
  URL.revokeObjectURL(a.href)
}
