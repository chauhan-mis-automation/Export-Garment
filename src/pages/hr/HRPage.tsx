import { AlertCircle, CheckCircle2, Download, Lock, Pencil, Play, Plus, Printer, RefreshCw, Save, Settings2, Unlock, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Empty, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import {
  ALLOC_ROLES,
  ATT_ROLES,
  ATT_STATUS,
  DEPARTMENTS,
  EMP_TYPES,
  HR_EDIT_ROLES,
  LEAVE_TYPES,
  PAY_ROLES,
  addAlloc,
  csvObjects,
  addLeave,
  adjustPayLine,
  computePayroll,
  decideLeave,
  fetchAllocs,
  fetchAttendance,
  fetchEmployees,
  fetchLeaves,
  fetchPay,
  fetchPayLines,
  fetchPayRules,
  fetchPayRun,
  fetchProductivity,
  fetchShifts,
  lockPayroll,
  markAttendance,
  monthDays,
  savePay,
  savePayRules,
  saveEmployee,
  type Alloc,
  type Att,
  type Employee,
  type Leave,
  type Pay,
  type PayLine,
  type PayRun,
  type Prod,
  type Shift,
} from '../../lib/hr'
import { fetchHourly, fetchLines, fetchOperations, fetchProdStyles, nf, thisMonth, type Hourly, type Line, type Operation, type ProdStyle } from '../../lib/production'


type Tab = 'employees' | 'attendance' | 'leave' | 'payroll' | 'allocation' | 'productivity'
type ShowFn = (t: 'success' | 'error', m: string) => void
const inr = (n: number | null | undefined) => (n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }))
const curMonth = () => todayISO().slice(0, 7)

/** PDF Page 9 — Module 16: HR, Attendance & Payroll */
export default function HRPage() {
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const isSuper = role === 'super_admin'
  const canEdit = HR_EDIT_ROLES.includes(role)
  const canAtt = ATT_ROLES.includes(role)
  const canPay = PAY_ROLES.includes(role)
  const canAlloc = ALLOC_ROLES.includes(role)
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'employees'
  const { toast, show } = useToast()
  const [emps, setEmps] = useState<Employee[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [shifts, setShifts] = useState<Shift[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [e, l, s] = await Promise.all([fetchEmployees(), fetchLines(), fetchShifts()])
      setEmps(e)
      setLines(l)
      setShifts(s)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const active = emps.filter((e) => e.is_active)
  const tabs: [Tab, string][] = [
    ['employees', `Employees (${active.length})`],
    ...(canAtt ? ([['attendance', 'Attendance & OT'], ['leave', 'Leave']] as [Tab, string][]) : []),
    ...(canPay ? ([['payroll', 'Payroll']] as [Tab, string][]) : []),
    ['allocation', 'Line allocation'],
    ['productivity', 'Productivity'],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">HR, Attendance & Payroll</h2>
          <p className="mt-1 text-sm text-text-muted">Employee master · shifts · attendance, leave & OT · payroll · line allocation · operator-wise output & efficiency</p>
        </div>
        <button onClick={load} className="btn-ghost" aria-label="Refresh">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      <Tabs tabs={tabs} value={tab} onChange={(x) => setParams({ tab: x }, { replace: true })} />
      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}
      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-linen-200/60" />
      ) : (
        <>
          {tab === 'employees' && <EmployeesTab emps={emps} lines={lines} shifts={shifts} canEdit={canEdit} canPay={canPay} reload={load} show={show} />}
          {tab === 'attendance' && canAtt && <AttendanceTab emps={active} lines={lines} show={show} />}
          {tab === 'leave' && canAtt && <LeaveTab emps={active} canApprove={rights.includes('leave') || isSuper} show={show} />}
          {tab === 'payroll' && canPay && <PayrollTab emps={emps} canLock={rights.includes('payroll') || isSuper} show={show} />}
          {tab === 'allocation' && <AllocationTab emps={active} lines={lines} canEdit={canAlloc} reload={load} show={show} />}
          {tab === 'productivity' && <ProductivityTab lines={lines} />}
        </>
      )}
      <Toast toast={toast} />
    </div>
  )
}

/* ---------------- Employees ---------------- */

function EmployeesTab({ emps, lines, shifts, canEdit, canPay, reload, show }: { emps: Employee[]; lines: Line[]; shifts: Shift[]; canEdit: boolean; canPay: boolean; reload: () => void; show: ShowFn }) {
  const [q, setQ] = useState('')
  const [dept, setDept] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [edit, setEdit] = useState<Employee | 'new' | null>(null)
  const list = emps.filter(
    (e) =>
      (showInactive || e.is_active) &&
      (!dept || e.department === dept) &&
      (!q || `${e.full_name} ${e.emp_code} ${e.designation ?? ''} ${e.skill ?? ''}`.toLowerCase().includes(q.toLowerCase())),
  )
  const depts = [...new Set(emps.map((e) => e.department))].sort()
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name / code / skill…" className="input !w-64" />
        <select value={dept} onChange={(e) => setDept(e.target.value)} className="input-select !w-44">
          <option value="">All departments</option>
          {depts.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-text-muted">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show left / inactive
        </label>
        <div className="ml-auto flex gap-2">
          <button
            className="btn-ghost"
            onClick={() =>
              csvObjects(
                'employees.csv',
                list.map((e) => ({ Code: e.emp_code, Name: e.full_name, Department: e.department, Designation: e.designation ?? '', Type: e.emp_type, Line: e.line?.name ?? '', Shift: e.shift_code ?? '', Skill: e.skill ?? '', Grade: e.skill_grade ?? '', Manager: e.manager?.full_name ?? '', DOJ: e.doj ?? '', Active: e.is_active ? 'Yes' : 'No' })),
              )
            }
          >
            <Download size={15} /> CSV
          </button>
          {canEdit && (
            <button className="btn-primary" onClick={() => setEdit('new')}>
              <Plus size={16} /> Add employee
            </button>
          )}
        </div>
      </div>
      <div className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        {list.length === 0 ? (
          <Empty text={emps.length ? 'No employee matches the filter.' : 'No employees yet. HR adds the employee master here (operators, supervisors, staff).'} />
        ) : (
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Name</Th>
                <Th>Department · designation</Th>
                <Th>Type</Th>
                <Th>Line · shift</Th>
                <Th>Skill</Th>
                <Th>Reports to</Th>
                <Th>Joined</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className={`border-t border-linen-200 ${e.is_active ? '' : 'opacity-50'}`}>
                  <td className="px-3 py-2 font-mono text-xs">{e.emp_code}</td>
                  <td className="px-3 py-2 font-medium text-text-strong">{e.full_name}</td>
                  <td className="px-3 py-2">
                    {e.department}
                    {e.designation && <span className="text-text-muted"> · {e.designation}</span>}
                  </td>
                  <td className="px-3 py-2 capitalize">{e.emp_type}</td>
                  <td className="px-3 py-2">
                    {e.line?.name ?? '—'} <span className="text-text-muted">· {e.shift_code ?? 'G'}</span>
                  </td>
                  <td className="px-3 py-2">
                    {e.skill ?? '—'}
                    {e.skill_grade && <span className="ml-1 rounded bg-linen-200 px-1.5 text-xs">{e.skill_grade}</span>}
                  </td>
                  <td className="px-3 py-2 text-text-muted">{e.manager?.full_name ?? '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-text-muted">{e.doj ? formatDate(e.doj) : '—'}</td>
                  <td className="px-3 py-2 text-right">
                    {canEdit && (
                      <button className="btn-ghost !px-2 !py-1" onClick={() => setEdit(e)} aria-label="Edit">
                        <Pencil size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {edit && <EmployeeModal emp={edit === 'new' ? null : edit} emps={emps} lines={lines} shifts={shifts} canPay={canPay} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); show('success', 'Employee saved') }} />}
    </section>
  )
}

const blankPay = (id: string): Pay => ({ employee_id: id, wage_type: 'monthly', monthly_salary: 0, daily_wage: 0, piece_rate: 0, pf_applicable: true, esi_applicable: true, pt_amount: 0, bank_name: null, bank_account: null, ifsc: null, pan: null, aadhaar_last4: null, uan: null, esic_no: null, address: null })

function EmployeeModal({ emp, emps, lines, shifts, canPay, onClose, onSaved }: { emp: Employee | null; emps: Employee[]; lines: Line[]; shifts: Shift[]; canPay: boolean; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Partial<Employee>>(emp ?? { department: 'Production', emp_type: 'operator', shift_code: 'G', is_active: true })
  const [pay, setPay] = useState<Pay>(blankPay(emp?.id ?? ''))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (emp && canPay) fetchPay(emp.id).then((p) => p && setPay(p), () => {})
  }, [emp, canPay])
  const set = (x: Partial<Employee>) => setF((o) => ({ ...o, ...x }))
  const sp = (x: Partial<Pay>) => setPay((o) => ({ ...o, ...x }))
  async function save() {
    if (!f.full_name?.trim()) return setErr('Name is required')
    setBusy(true)
    setErr(null)
    try {
      const id = await saveEmployee(emp?.id ?? null, f)
      if (canPay) await savePay({ ...pay, employee_id: id })
      onSaved()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }
  const sewLines = lines.filter((l) => l.is_active)
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={emp ? `${emp.full_name} · ${emp.emp_code}` : 'New employee'}
      subtitle="Basic details are visible to production; pay & bank details only to HR / Director."
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={save} disabled={busy}>
            {busy ? <Spinner /> : <Save size={15} />} Save
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <ErrorBox text={err} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Full name" required>
            <input className="input" value={f.full_name ?? ''} onChange={(e) => set({ full_name: e.target.value })} />
          </Field>
          <Field label="Employee code" hint="Blank = auto EMP-0001">
            <input className="input" value={f.emp_code ?? ''} onChange={(e) => set({ emp_code: e.target.value })} />
          </Field>
          <Field label="Phone">
            <input className="input" value={f.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
          <Field label="Department" required>
            <select className="input-select" value={f.department} onChange={(e) => set({ department: e.target.value })}>
              {[...new Set([...DEPARTMENTS, f.department ?? 'Production'])].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </Field>
          <Field label="Designation">
            <input className="input" value={f.designation ?? ''} onChange={(e) => set({ designation: e.target.value })} placeholder="Tailor / Line supervisor / Checker" />
          </Field>
          <Field label="Type">
            <select className="input-select" value={f.emp_type} onChange={(e) => set({ emp_type: e.target.value })}>
              {EMP_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reporting manager">
            <select className="input-select" value={f.reporting_manager_id ?? ''} onChange={(e) => set({ reporting_manager_id: e.target.value || null })}>
              <option value="">—</option>
              {emps
                .filter((x) => x.is_active && x.id !== emp?.id && ['supervisor', 'staff'].includes(x.emp_type))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.full_name} · {x.designation ?? x.department}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Line">
            <select className="input-select" value={f.line_id ?? ''} onChange={(e) => set({ line_id: e.target.value || null })}>
              <option value="">— (not on a line)</option>
              {sewLines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Shift">
            <select className="input-select" value={f.shift_code ?? 'G'} onChange={(e) => set({ shift_code: e.target.value })}>
              {shifts.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Skill / machine">
            <input className="input" value={f.skill ?? ''} onChange={(e) => set({ skill: e.target.value })} placeholder="SNLS, overlock, flatlock…" />
          </Field>
          <Field label="Skill grade">
            <select className="input-select" value={f.skill_grade ?? ''} onChange={(e) => set({ skill_grade: e.target.value || null })}>
              <option value="">—</option>
              <option>A</option>
              <option>B</option>
              <option>C</option>
            </select>
          </Field>
          <Field label="Gender">
            <select className="input-select" value={f.gender ?? ''} onChange={(e) => set({ gender: e.target.value || null })}>
              <option value="">—</option>
              <option>Female</option>
              <option>Male</option>
              <option>Other</option>
            </select>
          </Field>
          <Field label="Date of joining">
            <input type="date" className="input" value={f.doj ?? ''} onChange={(e) => set({ doj: e.target.value })} />
          </Field>
          <Field label="Exit date">
            <input type="date" className="input" value={f.exit_date ?? ''} onChange={(e) => set({ exit_date: e.target.value, is_active: !e.target.value })} />
          </Field>
          <Field label="Status">
            <select className="input-select" value={f.is_active ? '1' : '0'} onChange={(e) => set({ is_active: e.target.value === '1' })}>
              <option value="1">Active</option>
              <option value="0">Left / inactive</option>
            </select>
          </Field>
        </div>
        {canPay && (
          <div className="rounded-xl border border-marigold-200 bg-marigold-50/40 p-4">
            <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-text-strong">
              <Lock size={14} /> Pay & statutory (confidential — HR / Director only)
            </p>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Wage type">
                <select className="input-select" value={pay.wage_type} onChange={(e) => sp({ wage_type: e.target.value as Pay['wage_type'] })}>
                  <option value="monthly">Monthly salary</option>
                  <option value="daily">Daily wage</option>
                  <option value="piece">Piece rate (₹ / SAM)</option>
                </select>
              </Field>
              {pay.wage_type === 'monthly' && (
                <Field label="Monthly gross (₹)">
                  <input type="number" className="input" value={pay.monthly_salary || ''} onChange={(e) => sp({ monthly_salary: Number(e.target.value) })} />
                </Field>
              )}
              {pay.wage_type !== 'monthly' && (
                <Field label="Daily wage (₹)" hint={pay.wage_type === 'piece' ? 'Used for OT rate' : undefined}>
                  <input type="number" className="input" value={pay.daily_wage || ''} onChange={(e) => sp({ daily_wage: Number(e.target.value) })} />
                </Field>
              )}
              {pay.wage_type === 'piece' && (
                <Field label="₹ per standard minute" hint="Output × SMV × rate">
                  <input type="number" step="any" className="input" value={pay.piece_rate || ''} onChange={(e) => sp({ piece_rate: Number(e.target.value) })} />
                </Field>
              )}
              <Field label="Professional tax / month (₹)">
                <input type="number" className="input" value={pay.pt_amount || ''} onChange={(e) => sp({ pt_amount: Number(e.target.value) })} />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={pay.pf_applicable} onChange={(e) => sp({ pf_applicable: e.target.checked })} /> PF applicable
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={pay.esi_applicable} onChange={(e) => sp({ esi_applicable: e.target.checked })} /> ESI applicable
              </label>
              <Field label="UAN">
                <input className="input" value={pay.uan ?? ''} onChange={(e) => sp({ uan: e.target.value })} />
              </Field>
              <Field label="ESIC no.">
                <input className="input" value={pay.esic_no ?? ''} onChange={(e) => sp({ esic_no: e.target.value })} />
              </Field>
              <Field label="Bank">
                <input className="input" value={pay.bank_name ?? ''} onChange={(e) => sp({ bank_name: e.target.value })} />
              </Field>
              <Field label="Account no.">
                <input className="input" value={pay.bank_account ?? ''} onChange={(e) => sp({ bank_account: e.target.value })} />
              </Field>
              <Field label="IFSC">
                <input className="input" value={pay.ifsc ?? ''} onChange={(e) => sp({ ifsc: e.target.value.toUpperCase() })} />
              </Field>
              <Field label="PAN">
                <input className="input" value={pay.pan ?? ''} onChange={(e) => sp({ pan: e.target.value.toUpperCase() })} />
              </Field>
              <Field label="Aadhaar (last 4 only)">
                <input className="input" maxLength={4} value={pay.aadhaar_last4 ?? ''} onChange={(e) => sp({ aadhaar_last4: e.target.value.replace(/\D/g, '') })} />
              </Field>
              <Field label="Address" className="sm:col-span-3">
                <input className="input" value={pay.address ?? ''} onChange={(e) => sp({ address: e.target.value })} />
              </Field>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

/* ---------------- Attendance ---------------- */

type AttRow = { status: string; in_time: string; out_time: string; ot_hours: string; late_min: string; remarks: string }

function AttendanceTab({ emps, lines, show }: { emps: Employee[]; lines: Line[]; show: ShowFn }) {
  const [mode, setMode] = useState<'daily' | 'register'>('daily')
  const [date, setDate] = useState(todayISO())
  const [month, setMonth] = useState(curMonth())
  const [dept, setDept] = useState('')
  const [lineId, setLineId] = useState('')
  const [rows, setRows] = useState<Record<string, AttRow>>({})
  const [reg, setReg] = useState<Att[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const list = emps.filter((e) => (!dept || e.department === dept) && (!lineId || e.line_id === lineId))
  const depts = [...new Set(emps.map((e) => e.department))].sort()

  const loadDay = useCallback(async () => {
    const a = await fetchAttendance(date, date)
    const m: Record<string, AttRow> = {}
    for (const x of a) m[x.employee_id] = { status: x.status, in_time: x.in_time?.slice(0, 5) ?? '', out_time: x.out_time?.slice(0, 5) ?? '', ot_hours: x.ot_hours ? String(x.ot_hours) : '', late_min: x.late_min ? String(x.late_min) : '', remarks: x.remarks ?? '' }
    setRows(m)
  }, [date])
  const loadReg = useCallback(async () => {
    const d = monthDays(month)
    setReg(await fetchAttendance(d[0], d[d.length - 1]))
  }, [month])
  useEffect(() => {
    ;(mode === 'daily' ? loadDay() : loadReg()).catch((e) => setErr(e.message))
  }, [mode, loadDay, loadReg])

  const setR = (id: string, x: Partial<AttRow>) => setRows((o) => ({ ...o, [id]: { ...(o[id] ?? { status: '', in_time: '', out_time: '', ot_hours: '', late_min: '', remarks: '' }), ...x } }))
  async function save() {
    setBusy(true)
    setErr(null)
    try {
      const payload = list.filter((e) => rows[e.id]?.status).map((e) => ({ employee_id: e.id, ...rows[e.id], ot_hours: Number(rows[e.id].ot_hours) || 0, late_min: Number(rows[e.id].late_min) || 0 }))
      const n = await markAttendance(date, payload as unknown as Partial<Att>[])
      show('success', `Attendance saved for ${n} employees`)
      loadDay()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }
  const counts = ATT_STATUS.map((s) => [s.value, list.filter((e) => rows[e.id]?.status === s.value).length] as const)
  const days = monthDays(month)
  const regMap = useMemo(() => new Map(reg.map((a) => [`${a.employee_id}|${a.att_date}`, a])), [reg])

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg ring-1 ring-linen-300">
          {(['daily', 'register'] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={`px-3 py-1.5 text-sm ${mode === m ? 'bg-ink-700 text-white' : 'text-text-muted'} first:rounded-l-lg last:rounded-r-lg`}>
              {m === 'daily' ? 'Daily marking' : 'Monthly register'}
            </button>
          ))}
        </div>
        {mode === 'daily' ? <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} className="input !w-40" /> : <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="input !w-40" />}
        <select value={dept} onChange={(e) => setDept(e.target.value)} className="input-select !w-40">
          <option value="">All departments</option>
          {depts.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <select value={lineId} onChange={(e) => setLineId(e.target.value)} className="input-select !w-36">
          <option value="">All lines</option>
          {lines.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        {mode === 'daily' ? (
          <div className="ml-auto flex gap-2">
            <button className="btn-ghost" onClick={() => list.forEach((e) => !rows[e.id]?.status && setR(e.id, { status: 'P' }))}>
              <CheckCircle2 size={15} /> Unmarked → Present
            </button>
            <button className="btn-primary" onClick={save} disabled={busy}>
              {busy ? <Spinner /> : <Save size={15} />} Save attendance
            </button>
          </div>
        ) : (
          <button
            className="btn-ghost ml-auto"
            onClick={() =>
              csvObjects(
                `attendance-${month}.csv`,
                list.map((e) => {
                  const o: Record<string, string | number> = { Code: e.emp_code, Name: e.full_name, Department: e.department }
                  let p = 0
                  let ot = 0
                  for (const d of days) {
                    const a = regMap.get(`${e.id}|${d}`)
                    o[d.slice(8)] = a?.status ?? ''
                    p += a?.status === 'P' ? 1 : a?.status === 'HD' ? 0.5 : 0
                    ot += Number(a?.ot_hours ?? 0)
                  }
                  o.Present = p
                  o['OT hrs'] = ot
                  return o
                }),
              )
            }
          >
            <Download size={15} /> CSV
          </button>
        )}
      </div>
      <ErrorBox text={err} />
      {mode === 'daily' && (
        <div className="flex flex-wrap gap-2 text-xs">
          {counts.map(([k, n]) => {
            const s = ATT_STATUS.find((x) => x.value === k)!
            return (
              <span key={k} className={`rounded-full px-2.5 py-1 ${s.cls}`}>
                {s.label}: {n}
              </span>
            )
          })}
          <span className="rounded-full bg-linen-200 px-2.5 py-1">Not marked: {list.filter((e) => !rows[e.id]?.status).length}</span>
        </div>
      )}
      <div className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        {list.length === 0 ? (
          <Empty text="No active employees. Add them in the Employees tab." />
        ) : mode === 'daily' ? (
          <table className="w-full min-w-[1050px] text-sm">
            <thead>
              <tr>
                <Th>Employee</Th>
                <Th>Status</Th>
                <Th>In</Th>
                <Th>Out</Th>
                <Th right>OT hrs</Th>
                <Th right>Late min</Th>
                <Th>Remarks</Th>
              </tr>
            </thead>
            <tbody>
              {list.map((e) => {
                const r = rows[e.id]
                return (
                  <tr key={e.id} className="border-t border-linen-200">
                    <td className="px-3 py-1.5">
                      <div className="font-medium text-text-strong">{e.full_name}</div>
                      <div className="text-xs text-text-muted">
                        {e.emp_code} · {e.department}
                        {e.line ? ` · ${e.line.name}` : ''}
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex gap-1">
                        {ATT_STATUS.map((s) => (
                          <button key={s.value} title={s.label} onClick={() => setR(e.id, { status: s.value })} className={`h-7 min-w-8 rounded-md px-1.5 text-xs font-semibold ${r?.status === s.value ? s.cls : 'bg-linen-200/70 text-text-muted hover:bg-linen-300'}`}>
                            {s.value}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <input type="time" value={r?.in_time ?? ''} onChange={(x) => setR(e.id, { in_time: x.target.value })} className="input !w-32 !py-1 text-xs" />
                    </td>
                    <td className="px-2 py-1.5">
                      <input type="time" value={r?.out_time ?? ''} onChange={(x) => setR(e.id, { out_time: x.target.value })} className="input !w-32 !py-1 text-xs" />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <input type="number" min={0} step={0.5} value={r?.ot_hours ?? ''} onChange={(x) => setR(e.id, { ot_hours: x.target.value })} className="input !w-20 !py-1 text-right text-xs" />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <input type="number" min={0} value={r?.late_min ?? ''} onChange={(x) => setR(e.id, { late_min: x.target.value })} className="input !w-20 !py-1 text-right text-xs" />
                    </td>
                    <td className="px-2 py-1.5">
                      <input value={r?.remarks ?? ''} onChange={(x) => setR(e.id, { remarks: x.target.value })} className="input !py-1 text-xs" />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : (
          <table className="text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 bg-linen-50 px-3 py-2 text-left font-medium text-text-muted">Employee</th>
                {days.map((d) => (
                  <th key={d} className="w-7 px-0.5 py-2 text-center font-medium text-text-muted">
                    {Number(d.slice(8))}
                  </th>
                ))}
                <th className="px-2 py-2 text-right font-medium text-text-muted">Present</th>
                <th className="px-2 py-2 text-right font-medium text-text-muted">Absent</th>
                <th className="px-2 py-2 text-right font-medium text-text-muted">OT hrs</th>
              </tr>
            </thead>
            <tbody>
              {list.map((e) => {
                let p = 0
                let a = 0
                let ot = 0
                return (
                  <tr key={e.id} className="border-t border-linen-200">
                    <td className="sticky left-0 bg-linen-50 px-3 py-1.5 whitespace-nowrap">
                      <span className="font-medium text-text-strong">{e.full_name}</span> <span className="text-text-muted">{e.emp_code}</span>
                    </td>
                    {days.map((d) => {
                      const x = regMap.get(`${e.id}|${d}`)
                      if (x) {
                        p += x.status === 'P' ? 1 : x.status === 'HD' ? 0.5 : 0
                        a += ['A', 'LWP'].includes(x.status) ? 1 : x.status === 'HD' ? 0.5 : 0
                        ot += Number(x.ot_hours)
                      }
                      const s = ATT_STATUS.find((y) => y.value === x?.status)
                      return (
                        <td key={d} className="px-0.5 py-1 text-center" title={x ? `${s?.label}${x.ot_hours ? ` · OT ${x.ot_hours}h` : ''}${x.remarks ? ` · ${x.remarks}` : ''}` : ''}>
                          {x ? <span className={`inline-block w-6 rounded py-0.5 text-[10px] font-semibold ${s?.cls}`}>{x.status}</span> : <span className="text-linen-400">·</span>}
                        </td>
                      )
                    })}
                    <td className="px-2 py-1 text-right font-semibold">{p}</td>
                    <td className="px-2 py-1 text-right">{a}</td>
                    <td className="px-2 py-1 text-right">{ot}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-xs text-text-muted">P present · HD half day · A absent · L paid leave · LWP leave without pay · WO weekly off · H holiday. Once a month's payroll is locked, its attendance can't change.</p>
    </section>
  )
}

/* ---------------- Leave ---------------- */

function LeaveTab({ emps, canApprove, show }: { emps: Employee[]; canApprove: boolean; show: ShowFn }) {
  const [list, setList] = useState<Leave[]>([])
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ employee_id: '', leave_type: 'CL', from_date: todayISO(), to_date: todayISO(), days: '1', reason: '' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => fetchLeaves().then(setList, (e) => setErr(e.message)), [])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    const d = Math.round((Date.parse(f.to_date + 'T00:00:00Z') - Date.parse(f.from_date + 'T00:00:00Z')) / 86400000) + 1
    if (d > 0) setF((o) => ({ ...o, days: String(d) }))
  }, [f.from_date, f.to_date])
  async function add() {
    if (!f.employee_id) return setErr('Pick an employee')
    setBusy(true)
    setErr(null)
    try {
      await addLeave({ ...f, days: Number(f.days) })
      setOpen(false)
      show('success', 'Leave request added — approver notified on the Leave tab')
      load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }
  async function decide(id: string, ok: boolean) {
    const note = ok ? '' : prompt('Reason for rejecting?') ?? ''
    try {
      await decideLeave(id, ok, note)
      show('success', ok ? 'Leave approved — attendance marked L / LWP' : 'Leave rejected')
      load()
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Failed')
    }
  }
  const pill: Record<string, string> = { pending: 'bg-marigold-100 text-marigold-800', approved: 'bg-emerald-100 text-emerald-800', rejected: 'bg-red-100 text-red-800', cancelled: 'bg-linen-200 text-text-muted' }
  return (
    <section className="space-y-3">
      <div className="flex justify-between">
        <p className="text-sm text-text-muted">{canApprove ? 'You can approve leave.' : 'Leave approver is set in Admin → Security & approvals (default HR / Director).'}</p>
        <button className="btn-primary" onClick={() => setOpen(true)}>
          <Plus size={16} /> Leave request
        </button>
      </div>
      <ErrorBox text={err} />
      <div className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        {list.length === 0 ? (
          <Empty text="No leave requests yet." />
        ) : (
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr>
                <Th>Employee</Th>
                <Th>Type</Th>
                <Th>From – to</Th>
                <Th right>Days</Th>
                <Th>Reason</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {list.map((l) => (
                <tr key={l.id} className="border-t border-linen-200">
                  <td className="px-3 py-2">
                    <span className="font-medium text-text-strong">{l.employee?.full_name}</span> <span className="text-xs text-text-muted">{l.employee?.emp_code}</span>
                  </td>
                  <td className="px-3 py-2">{l.leave_type}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatDate(l.from_date)} – {formatDate(l.to_date)}
                  </td>
                  <td className="px-3 py-2 text-right">{l.days}</td>
                  <td className="px-3 py-2 text-text-muted">
                    {l.reason ?? '—'}
                    {l.decision_note && <div className="text-xs">Note: {l.decision_note}</div>}
                  </td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs capitalize ${pill[l.status]}`}>{l.status}</span>
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {canApprove && l.status === 'pending' && (
                      <>
                        <button className="btn-ghost !px-2 !py-1 text-emerald-700" onClick={() => decide(l.id, true)}>
                          <CheckCircle2 size={14} /> Approve
                        </button>
                        <button className="btn-ghost !px-2 !py-1 text-red-700" onClick={() => decide(l.id, false)}>
                          <X size={14} /> Reject
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Leave request"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={add} disabled={busy}>
              {busy ? <Spinner /> : <Save size={15} />} Submit
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <ErrorBox text={err} className="sm:col-span-2" />
          <Field label="Employee" required className="sm:col-span-2">
            <select className="input-select" value={f.employee_id} onChange={(e) => setF({ ...f, employee_id: e.target.value })}>
              <option value="">Select…</option>
              {emps.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.full_name} · {e.emp_code}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Leave type">
            <select className="input-select" value={f.leave_type} onChange={(e) => setF({ ...f, leave_type: e.target.value })}>
              {LEAVE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Days" hint="0.5 for half day">
            <input type="number" step={0.5} className="input" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} />
          </Field>
          <Field label="From">
            <input type="date" className="input" value={f.from_date} onChange={(e) => setF({ ...f, from_date: e.target.value, to_date: e.target.value > f.to_date ? e.target.value : f.to_date })} />
          </Field>
          <Field label="To">
            <input type="date" className="input" value={f.to_date} min={f.from_date} onChange={(e) => setF({ ...f, to_date: e.target.value })} />
          </Field>
          <Field label="Reason" className="sm:col-span-2">
            <input className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
        </div>
      </Modal>
    </section>
  )
}

/* ---------------- Payroll ---------------- */

function PayrollTab({ emps, canLock, show }: { emps: Employee[]; canLock: boolean; show: ShowFn }) {
  const [month, setMonth] = useState(curMonth())
  const [run, setRun] = useState<PayRun | null>(null)
  const [lines, setLines] = useState<PayLine[]>([])
  const [rules, setRules] = useState<Record<string, unknown>>({})
  const [busy, setBusy] = useState(false)
  const [adj, setAdj] = useState<PayLine | null>(null)
  const [rulesOpen, setRulesOpen] = useState(false)
  const em = useMemo(() => new Map(emps.map((e) => [e.id, e])), [emps])
  const load = useCallback(async () => {
    const [r, l, ru] = await Promise.all([fetchPayRun(month), fetchPayLines(month), fetchPayRules()])
    setRun(r)
    setLines(l.sort((a, b) => (em.get(a.employee_id)?.emp_code ?? '').localeCompare(em.get(b.employee_id)?.emp_code ?? '')))
    setRules(ru)
  }, [month, em])
  useEffect(() => {
    load().catch((e) => show('error', e.message))
  }, [load, show])
  const locked = run?.status === 'locked'
  async function act(fn: () => Promise<unknown>, msg: string) {
    setBusy(true)
    try {
      await fn()
      show('success', msg)
      await load()
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }
  const tot = lines.reduce((a, l) => ({ gross: a.gross + Number(l.gross), pf: a.pf + Number(l.pf), esi: a.esi + Number(l.esi), pt: a.pt + Number(l.pt), ded: a.ded + Number(l.advance_deduction) + Number(l.other_deduction), net: a.net + Number(l.net_pay) }), { gross: 0, pf: 0, esi: 0, pt: 0, ded: 0, net: 0 })
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="input !w-40" />
        {run && <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${locked ? 'bg-emerald-100 text-emerald-800' : 'bg-marigold-100 text-marigold-800'}`}>{locked ? `Locked ${run.locked_at ? formatDate(run.locked_at) : ''}` : 'Draft'}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={() => setRulesOpen(true)}>
            <Settings2 size={15} /> Rules
          </button>
          {!locked && (
            <button className="btn-primary" disabled={busy} onClick={() => act(() => computePayroll(month), 'Payroll calculated from attendance')}>
              {busy ? <Spinner /> : <Play size={15} />} {run ? 'Recalculate' : 'Run payroll'}
            </button>
          )}
          {run && canLock && (
            <button className="btn-ghost" disabled={busy} onClick={() => confirm(locked ? 'Unlock this month? Attendance becomes editable again.' : 'Lock payroll? Attendance for this month will be frozen.') && act(() => lockPayroll(month, locked), locked ? 'Unlocked' : 'Payroll locked')}>
              {locked ? <Unlock size={15} /> : <Lock size={15} />} {locked ? 'Unlock' : 'Lock'}
            </button>
          )}
          {lines.length > 0 && (
            <>
              <button
                className="btn-ghost"
                onClick={() =>
                  csvObjects(
                    `salary-register-${month}.csv`,
                    lines.map((l) => {
                      const e = em.get(l.employee_id)
                      return { Code: e?.emp_code ?? '', Name: e?.full_name ?? '', Department: e?.department ?? '', 'Wage type': l.wage_type, 'Paid days': l.paid_days, 'Absent days': l.absent_days, 'OT hrs': l.ot_hours, Basic: l.basic_earning, OT: l.ot_amount, 'Other earning': l.other_earning, Gross: l.gross, PF: l.pf, ESI: l.esi, PT: l.pt, Advance: l.advance_deduction, 'Other deduction': l.other_deduction, 'Net pay': l.net_pay }
                    }),
                  )
                }
              >
                <Download size={15} /> Salary register
              </button>
              <Link to={`/hr/payslips?month=${month}`} target="_blank" className="btn-ghost">
                <Printer size={15} /> Payslips
              </Link>
            </>
          )}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-5">
        {[
          ['Employees', String(lines.length)],
          ['Gross', inr(tot.gross)],
          ['PF + ESI + PT', inr(tot.pf + tot.esi + tot.pt)],
          ['Advance / other', inr(tot.ded)],
          ['Net payable', inr(tot.net)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-linen-50 px-4 py-3 ring-1 ring-linen-200">
            <p className="text-xs text-text-muted">{k}</p>
            <p className="mt-1 text-lg font-semibold text-text-strong">{v}</p>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        {lines.length === 0 ? (
          <Empty text="Payroll not run for this month. Mark attendance, then press “Run payroll”." />
        ) : (
          <table className="w-full min-w-[1060px] text-sm">
            <thead>
              <tr>
                <Th>Employee</Th>
                <Th right>Paid days</Th>
                <Th right>OT hrs</Th>
                <Th right>Basic</Th>
                <Th right>OT</Th>
                <Th right>Other +</Th>
                <Th right>Gross</Th>
                <Th right>PF</Th>
                <Th right>ESI</Th>
                <Th right>PT</Th>
                <Th right>Adv / other −</Th>
                <Th right>Net pay</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const e = em.get(l.employee_id)
                return (
                  <tr key={l.employee_id} className="border-t border-linen-200">
                    <td className="px-2 py-2">
                      <div className="font-medium text-text-strong">{e?.full_name}</div>
                      <div className="text-xs text-text-muted">
                        {e?.emp_code} · {l.wage_type}
                        {l.wage_type === 'piece' && ` · ${nf(l.earned_minutes)} SAM`}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right">
                      {l.paid_days}
                      <span className="text-xs text-text-muted">/{l.month_days}</span>
                    </td>
                    <td className="px-2 py-2 text-right">{nf(l.ot_hours, 1)}</td>
                    <td className="px-2 py-2 text-right">{inr(l.basic_earning)}</td>
                    <td className="px-2 py-2 text-right">{inr(l.ot_amount)}</td>
                    <td className="px-2 py-2 text-right">{Number(l.other_earning) ? inr(l.other_earning) : '—'}</td>
                    <td className="px-2 py-2 text-right font-medium">{inr(l.gross)}</td>
                    <td className="px-2 py-2 text-right">{inr(l.pf)}</td>
                    <td className="px-2 py-2 text-right">{inr(l.esi)}</td>
                    <td className="px-2 py-2 text-right">{inr(l.pt)}</td>
                    <td className="px-2 py-2 text-right">{Number(l.advance_deduction) + Number(l.other_deduction) ? inr(Number(l.advance_deduction) + Number(l.other_deduction)) : '—'}</td>
                    <td className="px-2 py-2 text-right font-semibold text-ink-800">{inr(l.net_pay)}</td>
                    <td className="px-2 py-2 text-right whitespace-nowrap">
                      {!locked && (
                        <button className="btn-ghost !px-2 !py-1" onClick={() => setAdj(l)} aria-label="Adjust">
                          <Pencil size={14} />
                        </button>
                      )}
                      <Link to={`/hr/payslips?month=${month}&emp=${l.employee_id}`} target="_blank" className="btn-ghost !px-2 !py-1" aria-label="Payslip">
                        <Printer size={14} />
                      </Link>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-xs text-text-muted">
        Monthly staff: salary × (month days − absent / LWP) ÷ month days. Daily wage: wage × (present + paid leave + holiday). Piece rate: output × SMV × ₹/SAM (operator-wise sewing entries). PF / ESI / OT rates come from “Rules” — confirm them with your CA / compliance before locking.
      </p>
      {adj && <AdjustModal line={adj} name={em.get(adj.employee_id)?.full_name ?? ''} onClose={() => setAdj(null)} onSave={(oe, adv, od, rem) => act(() => adjustPayLine(month, adj.employee_id, oe, adv, od, rem), 'Adjusted').then(() => setAdj(null))} />}
      {rulesOpen && <RulesModal rules={rules} onClose={() => setRulesOpen(false)} onSave={(r) => act(() => savePayRules(r), 'Rules saved — press Recalculate').then(() => setRulesOpen(false))} />}
    </section>
  )
}

function AdjustModal({ line, name, onClose, onSave }: { line: PayLine; name: string; onClose: () => void; onSave: (oe: number, adv: number, od: number, rem: string) => void }) {
  const [oe, setOe] = useState(String(line.other_earning || ''))
  const [adv, setAdv] = useState(String(line.advance_deduction || ''))
  const [od, setOd] = useState(String(line.other_deduction || ''))
  const [rem, setRem] = useState(line.remarks ?? '')
  return (
    <Modal
      open
      onClose={onClose}
      title={`Adjust · ${name}`}
      subtitle="Bonus / incentive, salary advance recovery, canteen / other deductions"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => onSave(Number(oe) || 0, Number(adv) || 0, Number(od) || 0, rem)}>
            <Save size={15} /> Save
          </button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Other earning (₹)">
          <input type="number" className="input" value={oe} onChange={(e) => setOe(e.target.value)} />
        </Field>
        <Field label="Advance recovery (₹)">
          <input type="number" className="input" value={adv} onChange={(e) => setAdv(e.target.value)} />
        </Field>
        <Field label="Other deduction (₹)">
          <input type="number" className="input" value={od} onChange={(e) => setOd(e.target.value)} />
        </Field>
        <Field label="Remarks" className="sm:col-span-3">
          <input className="input" value={rem} onChange={(e) => setRem(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

function RulesModal({ rules, onClose, onSave }: { rules: Record<string, unknown>; onClose: () => void; onSave: (r: Record<string, unknown>) => void }) {
  const keys: [string, string][] = [
    ['pf_pct', 'Employee PF %'],
    ['pf_wage_cap', 'PF wage ceiling (₹)'],
    ['esi_pct', 'Employee ESI %'],
    ['esi_wage_limit', 'ESI gross limit (₹)'],
    ['ot_multiplier', 'OT rate (× hourly)'],
    ['hours_per_day', 'Hours per day'],
  ]
  const [f, setF] = useState<Record<string, string>>(Object.fromEntries(keys.map(([k]) => [k, String(rules[k] ?? '')])))
  return (
    <Modal
      open
      onClose={onClose}
      title="Payroll rules"
      subtitle="Company policy + statutory rules — confirm with your CA. Applies on next Run / Recalculate."
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => onSave(Object.fromEntries(keys.map(([k]) => [k, Number(f[k]) || 0])))}>
            <Save size={15} /> Save rules
          </button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {keys.map(([k, l]) => (
          <Field key={k} label={l}>
            <input type="number" step="any" className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          </Field>
        ))}
      </div>
    </Modal>
  )
}

/* ---------------- Line allocation ---------------- */

function AllocationTab({ emps, lines, canEdit, reload, show }: { emps: Employee[]; lines: Line[]; canEdit: boolean; reload: () => void; show: ShowFn }) {
  const [allocs, setAllocs] = useState<Alloc[]>([])
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ employee_id: '', line_id: '', operation: '', machine_no: '', from_date: todayISO() })
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(() => fetchAllocs().then(setAllocs, (e) => setErr(e.message)), [])
  useEffect(() => {
    load()
  }, [load])
  const current = useMemo(() => {
    const m = new Map<string, Alloc>()
    for (const a of allocs) if (!a.to_date && !m.has(a.employee_id)) m.set(a.employee_id, a)
    return m
  }, [allocs])
  async function save() {
    if (!f.employee_id || !f.line_id) return setErr('Employee and line are required')
    try {
      await addAlloc(f)
      setOpen(false)
      show('success', 'Allocated')
      load()
      reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed')
    }
  }
  const prodLines = lines.filter((l) => l.is_active)
  return (
    <section className="space-y-4">
      <div className="flex justify-between">
        <p className="text-sm text-text-muted">Which operator / supervisor sits on which line and operation. History is kept when someone moves.</p>
        {canEdit && (
          <button className="btn-primary" onClick={() => setOpen(true)}>
            <Plus size={16} /> Allocate
          </button>
        )}
      </div>
      <ErrorBox text={err} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {prodLines.map((l) => {
          const people = emps.filter((e) => e.line_id === l.id)
          return (
            <div key={l.id} className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
              <div className="mb-2 flex items-baseline justify-between">
                <p className="font-semibold text-text-strong">{l.name}</p>
                <p className="text-xs text-text-muted">
                  {people.length} people · planned {l.operators ?? '—'} operators
                </p>
              </div>
              {people.length === 0 ? (
                <p className="text-sm text-text-muted">Nobody allocated.</p>
              ) : (
                <ul className="divide-y divide-linen-200 text-sm">
                  {people
                    .sort((a, b) => Number(b.emp_type === 'supervisor') - Number(a.emp_type === 'supervisor'))
                    .map((e) => {
                      const a = current.get(e.id)
                      return (
                        <li key={e.id} className="flex justify-between gap-2 py-1.5">
                          <span>
                            <span className="font-medium">{e.full_name}</span> <span className="text-xs text-text-muted">{e.emp_type === 'supervisor' ? 'Supervisor' : e.skill ?? e.emp_type}</span>
                          </span>
                          <span className="text-right text-xs text-text-muted">
                            {a?.operation ?? ''}
                            {a?.machine_no ? ` · M/C ${a.machine_no}` : ''}
                          </span>
                        </li>
                      )
                    })}
                </ul>
              )}
            </div>
          )
        })}
      </div>
      {allocs.length > 0 && (
        <details className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Allocation history ({allocs.length})</summary>
          <table className="w-full text-sm">
            <tbody>
              {allocs.map((a) => (
                <tr key={a.id} className="border-t border-linen-200">
                  <td className="px-3 py-1.5">{emps.find((e) => e.id === a.employee_id)?.full_name ?? '—'}</td>
                  <td className="px-3 py-1.5">{a.line?.name}</td>
                  <td className="px-3 py-1.5">{a.operation ?? '—'}</td>
                  <td className="px-3 py-1.5 text-text-muted">
                    {formatDate(a.from_date)} → {a.to_date ? formatDate(a.to_date) : 'now'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Allocate to line"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={save}>
              <Save size={15} /> Save
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Employee" required>
            <select className="input-select" value={f.employee_id} onChange={(e) => setF({ ...f, employee_id: e.target.value })}>
              <option value="">Select…</option>
              {emps.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.full_name} · {e.emp_code} {e.line ? `(now ${e.line.name})` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Line" required>
            <select className="input-select" value={f.line_id} onChange={(e) => setF({ ...f, line_id: e.target.value })}>
              <option value="">Select…</option>
              {prodLines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Operation">
            <input className="input" value={f.operation} onChange={(e) => setF({ ...f, operation: e.target.value })} placeholder="Collar attach / Side seam / Line supervisor" />
          </Field>
          <Field label="Machine no.">
            <input className="input" value={f.machine_no} onChange={(e) => setF({ ...f, machine_no: e.target.value })} />
          </Field>
          <Field label="From date">
            <input type="date" className="input" value={f.from_date} onChange={(e) => setF({ ...f, from_date: e.target.value })} />
          </Field>
        </div>
      </Modal>
    </section>
  )
}

/* ---------------- Productivity + bottleneck ---------------- */

type Bottleneck = { style: ProdStyle | undefined; op: Operation; output: number; hours: number; perHour: number; capacity: number; isMin: boolean }

function ProductivityTab({ lines }: { lines: Line[] }) {
  const [range, setRange] = useState(thisMonth())
  const [rows, setRows] = useState<Prod[]>([])
  const [bn, setBn] = useState<Bottleneck[]>([])
  const [lineName, setLineName] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    setLoading(true)
    setErr(null)
    Promise.all([fetchProductivity(range.from, range.to), fetchHourly({ from: range.from, to: range.to }), fetchOperations(), fetchProdStyles()])
      .then(([p, h, ops, styles]) => {
        setRows(p)
        const sm = new Map(styles.map((s) => [s.order_style_id, s]))
        const opRows = h.filter((x: Hourly) => x.operation_id)
        const agg = new Map<string, { out: number; slots: Set<string> }>()
        for (const x of opRows) {
          const a = agg.get(x.operation_id!) ?? { out: 0, slots: new Set<string>() }
          a.out += x.output
          a.slots.add(`${x.entry_date}|${x.line_id}|${x.shift}|${x.hour_slot}`)
          agg.set(x.operation_id!, a)
        }
        const list: Bottleneck[] = ops
          .filter((o) => agg.has(o.id))
          .map((o) => {
            const a = agg.get(o.id)!
            return { style: sm.get(o.order_style_id), op: o, output: a.out, hours: a.slots.size, perHour: a.slots.size ? a.out / a.slots.size : 0, capacity: o.smv > 0 ? (60 / o.smv) * (o.operators || 1) : 0, isMin: false }
          })
        const byStyle = new Map<string, Bottleneck[]>()
        for (const b of list) byStyle.set(b.op.order_style_id, [...(byStyle.get(b.op.order_style_id) ?? []), b])
        for (const g of byStyle.values()) {
          const min = Math.min(...g.map((b) => b.perHour))
          g.forEach((b) => (b.isMin = g.length > 1 && b.perHour === min))
        }
        setBn(list.sort((a, b) => a.op.order_style_id.localeCompare(b.op.order_style_id) || a.op.seq - b.op.seq))
      })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false))
  }, [range])
  const list = rows.filter((r) => !lineName || r.line_name === lineName).sort((a, b) => (b.efficiency_pct ?? -1) - (a.efficiency_pct ?? -1))
  const effCls = (e: number | null) => (e == null ? 'text-text-muted' : e >= 70 ? 'text-emerald-700' : e >= 50 ? 'text-marigold-700' : 'text-red-700')
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className="input !w-40" />
        <span className="text-text-muted">to</span>
        <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} className="input !w-40" />
        <select value={lineName} onChange={(e) => setLineName(e.target.value)} className="input-select !w-36">
          <option value="">All lines</option>
          {lines.map((l) => (
            <option key={l.id}>{l.name}</option>
          ))}
        </select>
        <button
          className="btn-ghost ml-auto"
          onClick={() =>
            csvObjects(
              `operator-productivity-${range.from}-${range.to}.csv`,
              list.map((r) => ({ Code: r.emp_code, Name: r.full_name, Line: r.line_name ?? '', Skill: r.skill ?? '', 'Present days': r.present_days, 'OT hrs': r.ot_hours, Output: r.output_pcs, 'Earned min (SAM)': r.earned_minutes, 'Available min': r.available_minutes, 'Efficiency %': r.efficiency_pct ?? '', Rework: r.rework, Rejected: r.rejected, 'QC defects': r.qc_defects })),
            )
          }
        >
          <Download size={15} /> CSV
        </button>
      </div>
      <ErrorBox text={err} />
      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-linen-200/60" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
            <p className="px-4 pt-3 text-sm font-semibold text-text-strong">Operator-wise output & efficiency</p>
            {list.length === 0 ? (
              <Empty text="No data. Mark attendance and, in Sewing → Hourly, pick an operation + operator on a row." />
            ) : (
              <table className="w-full min-w-[1000px] text-sm">
                <thead>
                  <tr>
                    <Th>Operator</Th>
                    <Th>Line · skill</Th>
                    <Th right>Present</Th>
                    <Th right>OT hrs</Th>
                    <Th right>Output pcs</Th>
                    <Th right>Earned min</Th>
                    <Th right>Available min</Th>
                    <Th right>Efficiency</Th>
                    <Th right>Rework · rejected</Th>
                    <Th right>QC defects</Th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.employee_id} className="border-t border-linen-200">
                      <td className="px-3 py-2">
                        <span className="font-medium text-text-strong">{r.full_name}</span> <span className="text-xs text-text-muted">{r.emp_code}</span>
                      </td>
                      <td className="px-3 py-2 text-text-muted">
                        {r.line_name ?? '—'} · {r.skill ?? r.department}
                      </td>
                      <td className="px-3 py-2 text-right">{r.present_days}</td>
                      <td className="px-3 py-2 text-right">{nf(r.ot_hours, 1)}</td>
                      <td className="px-3 py-2 text-right">{nf(r.output_pcs)}</td>
                      <td className="px-3 py-2 text-right">{nf(r.earned_minutes)}</td>
                      <td className="px-3 py-2 text-right">{nf(r.available_minutes)}</td>
                      <td className={`px-3 py-2 text-right font-semibold ${effCls(r.efficiency_pct)}`}>{r.efficiency_pct == null ? '—' : `${r.efficiency_pct}%`}</td>
                      <td className="px-3 py-2 text-right">
                        {r.rework} · {r.rejected}
                      </td>
                      <td className="px-3 py-2 text-right">{r.qc_defects}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
            <p className="px-4 pt-3 text-sm font-semibold text-text-strong">Operation bottleneck (from operation-wise hourly entries)</p>
            {bn.length === 0 ? (
              <Empty text="No operation-wise entries in this period." />
            ) : (
              <table className="w-full min-w-[850px] text-sm">
                <thead>
                  <tr>
                    <Th>Style</Th>
                    <Th>Operation</Th>
                    <Th right>SMV</Th>
                    <Th right>Capacity / hr</Th>
                    <Th right>Hours recorded</Th>
                    <Th right>Output</Th>
                    <Th right>Actual / hr</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {bn.map((b) => (
                    <tr key={b.op.id} className={`border-t border-linen-200 ${b.isMin ? 'bg-red-50' : ''}`}>
                      <td className="px-3 py-2">{b.style ? `${b.style.style_no} · ${b.style.order_no}` : '—'}</td>
                      <td className="px-3 py-2">
                        {b.op.seq}. {b.op.operation}
                      </td>
                      <td className="px-3 py-2 text-right">{b.op.smv}</td>
                      <td className="px-3 py-2 text-right">{nf(b.capacity)}</td>
                      <td className="px-3 py-2 text-right">{b.hours}</td>
                      <td className="px-3 py-2 text-right">{nf(b.output)}</td>
                      <td className="px-3 py-2 text-right font-medium">{nf(b.perHour, 1)}</td>
                      <td className="px-3 py-2 text-xs font-semibold text-red-700">{b.isMin ? 'Bottleneck' : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <p className="text-xs text-text-muted">Efficiency = earned minutes (output × SMV) ÷ available minutes (present days × 8 h + OT) × 100. Reliable only when operator-wise entries are made for the whole shift.</p>
        </>
      )}
    </section>
  )
}
