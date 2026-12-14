import { supabase } from './supabase'
import { downloadCSV } from './reports'

/* ---------------- Module 16: HR, Attendance & Payroll (PDF Page 9) ---------------- */

export const HR_VIEW_ROLES = ['super_admin', 'director', 'hr_manager', 'production_manager', 'ppc_manager', 'qc_manager']
export const HR_EDIT_ROLES = ['super_admin', 'director', 'hr_manager']
export const ATT_ROLES = ['super_admin', 'director', 'hr_manager', 'production_manager']
export const PAY_ROLES = ['super_admin', 'director', 'hr_manager']
export const ALLOC_ROLES = ['super_admin', 'director', 'hr_manager', 'production_manager']

export const DEPARTMENTS = ['Production', 'Cutting', 'Sewing', 'Finishing', 'Quality', 'Packing', 'Store', 'Merchandising', 'Sampling', 'Purchase', 'Accounts', 'Export', 'HR & Admin', 'Maintenance', 'Management']
export const EMP_TYPES = [
  { value: 'operator', label: 'Operator' },
  { value: 'helper', label: 'Helper' },
  { value: 'supervisor', label: 'Supervisor' },
  { value: 'staff', label: 'Staff' },
  { value: 'contract', label: 'Contract' },
] as const
export const ATT_STATUS = [
  { value: 'P', label: 'Present', cls: 'bg-emerald-600 text-white' },
  { value: 'HD', label: 'Half day', cls: 'bg-emerald-200 text-emerald-900' },
  { value: 'A', label: 'Absent', cls: 'bg-red-600 text-white' },
  { value: 'L', label: 'Paid leave', cls: 'bg-ink-500 text-white' },
  { value: 'LWP', label: 'Leave w/o pay', cls: 'bg-red-200 text-red-900' },
  { value: 'WO', label: 'Weekly off', cls: 'bg-linen-300 text-text-strong' },
  { value: 'H', label: 'Holiday', cls: 'bg-marigold-200 text-marigold-800' },
] as const
export const LEAVE_TYPES = [
  { value: 'CL', label: 'Casual leave' },
  { value: 'SL', label: 'Sick leave' },
  { value: 'EL', label: 'Earned leave' },
  { value: 'LWP', label: 'Leave without pay' },
] as const

export type Employee = { id: string; emp_code: string; full_name: string; profile_id: string | null; department: string; designation: string | null; emp_type: string; reporting_manager_id: string | null; shift_code: string | null; line_id: string | null; skill: string | null; skill_grade: string | null; phone: string | null; gender: string | null; doj: string | null; exit_date: string | null; is_active: boolean; line: { name: string } | null; manager: { full_name: string } | null }
export type Pay = { employee_id: string; wage_type: 'monthly' | 'daily' | 'piece'; monthly_salary: number; daily_wage: number; piece_rate: number; pf_applicable: boolean; esi_applicable: boolean; pt_amount: number; bank_name: string | null; bank_account: string | null; ifsc: string | null; pan: string | null; aadhaar_last4: string | null; uan: string | null; esic_no: string | null; address: string | null }
export type Att = { employee_id: string; att_date: string; status: string; in_time: string | null; out_time: string | null; ot_hours: number; late_min: number; remarks: string | null }
export type Leave = { id: string; employee_id: string; leave_type: string; from_date: string; to_date: string; days: number; reason: string | null; status: string; decision_note: string | null; created_at: string; employee: { full_name: string; emp_code: string } | null }
export type PayLine = { month: string; employee_id: string; wage_type: string; month_days: number; present_days: number; paid_days: number; absent_days: number; ot_hours: number; earned_minutes: number; basic_earning: number; ot_amount: number; other_earning: number; gross: number; pf: number; esi: number; pt: number; advance_deduction: number; other_deduction: number; net_pay: number; remarks: string | null }
export type PayRun = { month: string; status: 'draft' | 'locked'; computed_at: string | null; locked_at: string | null; rules: Record<string, unknown> | null }
export type Alloc = { id: string; employee_id: string; line_id: string; operation: string | null; machine_no: string | null; from_date: string; to_date: string | null; line: { name: string } | null }
export type Prod = { employee_id: string; emp_code: string; full_name: string; department: string; line_name: string | null; skill: string | null; present_days: number; ot_hours: number; output_pcs: number; earned_minutes: number; available_minutes: number; efficiency_pct: number | null; rework: number; rejected: number; qc_defects: number }
export type Shift = { code: string; name: string; start_time: string; end_time: string; break_min: number; is_active: boolean }

function friendly(e: { code?: string; message: string }) {
  if (e.code === '42501') return new Error('You do not have permission to do this.')
  if (e.code === '23505') return new Error('Already exists (duplicate code).')
  return new Error(e.message)
}
async function q<T>(p: PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw friendly(error)
  return data as T
}
async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw friendly(error)
  return data as T
}

export const fetchEmployees = () =>
  q<Employee[]>(supabase.from('employees').select('*, line:production_lines(name), manager:employees!employees_reporting_manager_id_fkey(full_name)').order('is_active', { ascending: false }).order('emp_code'))
export async function saveEmployee(id: string | null, f: Partial<Employee>) {
  const row = {
    emp_code: f.emp_code?.trim() || null,
    full_name: f.full_name?.trim(),
    department: f.department,
    designation: f.designation || null,
    emp_type: f.emp_type,
    reporting_manager_id: f.reporting_manager_id || null,
    shift_code: f.shift_code || 'G',
    line_id: f.line_id || null,
    skill: f.skill || null,
    skill_grade: f.skill_grade || null,
    phone: f.phone || null,
    gender: f.gender || null,
    doj: f.doj || null,
    exit_date: f.exit_date || null,
    is_active: f.is_active ?? true,
    profile_id: f.profile_id || null,
    updated_at: new Date().toISOString(),
  }
  if (id) {
    await q(supabase.from('employees').update(row).eq('id', id))
    return id
  }
  return (await q<{ id: string }>(supabase.from('employees').insert(row).select('id').single())).id
}
export const fetchPay = (id: string) => q<Pay | null>(supabase.from('employee_pay').select('*').eq('employee_id', id).maybeSingle())
export const fetchAllPay = () => q<Pay[]>(supabase.from('employee_pay').select('*'))
export async function savePay(p: Pay) {
  await q(
    supabase.from('employee_pay').upsert({
      ...p,
      monthly_salary: Number(p.monthly_salary) || 0,
      daily_wage: Number(p.daily_wage) || 0,
      piece_rate: Number(p.piece_rate) || 0,
      pt_amount: Number(p.pt_amount) || 0,
      updated_at: new Date().toISOString(),
    }),
  )
}

export const fetchAttendance = (from: string, to: string) => q<Att[]>(supabase.from('attendance').select('*').gte('att_date', from).lte('att_date', to).limit(20000))
export const markAttendance = (date: string, rows: Partial<Att>[]) => rpc<number>('mark_attendance', { p: { att_date: date, rows } })
export const fetchLeaves = () => q<Leave[]>(supabase.from('leave_requests').select('*, employee:employees(full_name, emp_code)').order('created_at', { ascending: false }).limit(500))
export async function addLeave(f: { employee_id: string; leave_type: string; from_date: string; to_date: string; days: number; reason: string }) {
  await q(supabase.from('leave_requests').insert({ ...f, reason: f.reason || null }))
}
export const decideLeave = (id: string, ok: boolean, note?: string) => rpc('decide_leave', { p_id: id, p_approve: ok, p_note: note ?? null })

export const fetchPayRun = (m: string) => q<PayRun | null>(supabase.from('payroll_runs').select('*').eq('month', m).maybeSingle())
export const fetchPayLines = (m: string) => q<PayLine[]>(supabase.from('payroll_lines').select('*').eq('month', m))
export const computePayroll = (m: string) => rpc<number>('compute_payroll', { p_month: m })
export const adjustPayLine = (m: string, emp: string, oe: number, adv: number, od: number, rem: string) => rpc('adjust_payroll_line', { p_month: m, p_emp: emp, p_other_earning: oe, p_advance: adv, p_other_ded: od, p_remarks: rem })
export const lockPayroll = (m: string, unlock = false) => rpc('lock_payroll', { p_month: m, p_unlock: unlock })
export async function fetchPayRules() {
  const { data } = await supabase.from('app_settings').select('value').eq('key', 'payroll_rules').maybeSingle()
  return (data?.value ?? {}) as Record<string, unknown>
}

export const fetchAllocs = () => q<Alloc[]>(supabase.from('line_allocations').select('*, line:production_lines(name)').order('from_date', { ascending: false }))
export async function addAlloc(f: { employee_id: string; line_id: string; operation: string; machine_no: string; from_date: string }) {
  // purani allocation band karo
  await q(supabase.from('line_allocations').update({ to_date: f.from_date }).eq('employee_id', f.employee_id).is('to_date', null))
  await q(supabase.from('line_allocations').insert({ ...f, operation: f.operation || null, machine_no: f.machine_no || null }))
  await q(supabase.from('employees').update({ line_id: f.line_id }).eq('id', f.employee_id))
}
export const fetchProductivity = (from: string, to: string) => rpc<Prod[]>('operator_productivity', { p_from: from, p_to: to })
export const fetchShifts = () => q<Shift[]>(supabase.from('shifts').select('*').order('code'))
export const setInspectionOperator = (id: string, emp: string) => rpc('set_inspection_operator', { p_id: id, p_emp: emp })

export const monthDays = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  const n = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return Array.from({ length: n }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`)
}
export const savePayRules = (p: Record<string, unknown>) => rpc('save_payroll_rules', { p })

/** CSV from row objects (keys = header) */
export function csvObjects(filename: string, rows: Record<string, string | number | null | undefined>[]) {
  const header = rows.length ? Object.keys(rows[0]) : []
  downloadCSV(filename, header, rows.map((r) => header.map((h) => r[h])))
}
