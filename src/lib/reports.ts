import { todayISO } from './enquiries'
import { supabase } from './supabase'

/* ---------------- Date ranges ---------------- */

export type RangeKey = 'this_month' | 'last_3_months' | 'this_year' | 'all' | 'custom'

const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)

export function rangeFor(key: RangeKey, custom?: { from: string; to: string }): { from: string | null; to: string | null } {
  const now = new Date()
  if (key === 'this_month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: todayISO() }
  if (key === 'last_3_months') return { from: iso(new Date(now.getFullYear(), now.getMonth() - 2, 1)), to: todayISO() }
  if (key === 'this_year') return { from: iso(new Date(now.getFullYear(), 0, 1)), to: todayISO() }
  if (key === 'custom' && custom) return { from: custom.from || null, to: custom.to || null }
  return { from: null, to: null }
}

export const inRange = (d: string | null | undefined, r: { from: string | null; to: string | null }) => {
  if (!d) return false
  const day = d.slice(0, 10)
  return (!r.from || day >= r.from) && (!r.to || day <= r.to)
}

/* ---------------- Data ---------------- */

export type REnquiry = {
  id: string
  enquiry_no: string
  enquiry_date: string
  status: string
  lost_reason: string | null
  source: string
  priority: string
  product_category: string | null
  garment_type: string | null
  expected_qty: number | null
  target_price: number | null
  currency: string
  required_delivery_date: string | null
  owner_id: string
  owner: { full_name: string } | null
  buyer: { legal_name: string; country: string } | null
}

export type RFollowup = {
  id: string
  enquiry_id: string
  title: string
  due_date: string
  status: string
  done_at: string | null
  assigned_to: string
  assignee: { full_name: string } | null
  enquiry: { enquiry_no: string; buyer: { legal_name: string } | null } | null
}

export type RQuotation = {
  id: string
  quotation_no: string
  revision_no: number
  quote_date: string
  status: string
  currency: string
  quoted_price: number | null
  total_value: number | null
  enquiry: { id: string; enquiry_no: string; owner_id: string } | null
}

export type RHistory = { enquiry_id: string; to_status: string; changed_at: string }

export async function fetchSalesData() {
  const [e, f, q, h] = await Promise.all([
    supabase
      .from('enquiries')
      .select(
        'id, enquiry_no, enquiry_date, status, lost_reason, source, priority, product_category, garment_type, expected_qty, target_price, currency, required_delivery_date, owner_id, owner:profiles!enquiries_owner_id_fkey(full_name), buyer:buyers(legal_name, country)',
      )
      .order('enquiry_date', { ascending: false }),
    supabase
      .from('enquiry_followups')
      .select(
        'id, enquiry_id, title, due_date, status, done_at, assigned_to, assignee:profiles!enquiry_followups_assigned_to_fkey(full_name), enquiry:enquiries(enquiry_no, buyer:buyers(legal_name))',
      )
      .neq('status', 'cancelled'),
    supabase
      .from('quotations')
      .select('id, quotation_no, revision_no, quote_date, status, currency, quoted_price, total_value, enquiry:enquiries(id, enquiry_no, owner_id)')
      .eq('is_latest', true),
    supabase.from('enquiry_status_history').select('enquiry_id, to_status, changed_at').order('changed_at'),
  ])
  for (const r of [e, f, q, h]) if (r.error) throw r.error
  return {
    enquiries: e.data as unknown as REnquiry[],
    followups: f.data as unknown as RFollowup[],
    quotations: q.data as unknown as RQuotation[],
    history: h.data as unknown as RHistory[],
  }
}

/* ---------------- Helpers ---------------- */

export const OPEN_STATUSES = ['new', 'contacted', 'requirement_received', 'costing', 'quotation_sent', 'negotiation']

/** Conversion ratio = Won ÷ (Won + Lost) */
export function conversion(won: number, lost: number) {
  return won + lost === 0 ? null : (won / (won + lost)) * 100
}

export const daysBetween = (fromISO: string, toISO = todayISO()) =>
  Math.max(0, Math.round((new Date(toISO.slice(0, 10) + 'T00:00:00').getTime() - new Date(fromISO.slice(0, 10) + 'T00:00:00').getTime()) / 86400000))

/** Currency-wise total, e.g. { GBP: 37900, USD: 12000 } */
export function sumByCurrency<T>(rows: T[], ccy: (r: T) => string, val: (r: T) => number | null) {
  const m: Record<string, number> = {}
  rows.forEach((r) => {
    const v = val(r)
    if (v != null) m[ccy(r)] = (m[ccy(r)] ?? 0) + v
  })
  return m
}

export const fmtCcyMap = (m: Record<string, number>) =>
  Object.keys(m).length === 0
    ? '—'
    : Object.entries(m)
        .sort((a, b) => b[1] - a[1])
        .map(([c, v]) => `${c} ${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`)
        .join(' · ')

/* ---------------- CSV ---------------- */

export function downloadCSV(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = [header, ...rows].map((r) => r.map(esc).join(',')).join('\n')
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}
