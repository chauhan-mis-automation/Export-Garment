import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { COMPANY } from '../../config/brand'
import { fetchAllPay, fetchEmployees, fetchPayLines, fetchPayRun, type Employee, type Pay, type PayLine, type PayRun } from '../../lib/hr'

const r = (n: number) => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Payslips — one per page (?month=2026-12 [&emp=id]) */
export default function PayslipPrintPage() {
  const [params] = useSearchParams()
  const month = params.get('month') ?? ''
  const emp = params.get('emp')
  const [lines, setLines] = useState<PayLine[]>([])
  const [emps, setEmps] = useState<Map<string, Employee>>(new Map())
  const [pays, setPays] = useState<Map<string, Pay>>(new Map())
  const [run, setRun] = useState<PayRun | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    Promise.all([fetchPayLines(month), fetchEmployees(), fetchAllPay(), fetchPayRun(month)])
      .then(([l, e, p, ru]) => {
        setLines(l.filter((x) => !emp || x.employee_id === emp))
        setEmps(new Map(e.map((x) => [x.id, x])))
        setPays(new Map(p.map((x) => [x.employee_id, x])))
        setRun(ru)
        document.title = `Payslips ${month}`
      })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false))
  }, [month, emp])
  if (loading) return <FullPageLoader />
  if (err) return <p className="p-10 text-center text-red-700">{err}</p>
  const monthLabel = month ? new Date(month + '-01T00:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''
  const td = 'border border-gray-400 px-2 py-1'
  return (
    <div className="min-h-screen bg-linen-200/60 py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 12mm; } @media print { .no-print { display: none !important; } .slip { break-after: page; } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-4">
        <p className="text-sm text-text-muted">{lines.length} payslip(s) · {run?.status === 'locked' ? 'Locked' : 'Draft — lock payroll before issuing'}</p>
        <button onClick={() => window.print()} className="btn-primary">
          <Printer size={16} /> Print / Save PDF
        </button>
      </div>
      {lines.length === 0 && <p className="text-center">No payroll lines for {month}.</p>}
      {lines.map((l) => {
        const e = emps.get(l.employee_id)
        const p = pays.get(l.employee_id)
        const ded = Number(l.pf) + Number(l.esi) + Number(l.pt) + Number(l.advance_deduction) + Number(l.other_deduction)
        return (
          <div key={l.employee_id} className="slip mx-auto mb-6 max-w-[210mm] bg-white p-8 text-[12px] text-black print:mb-0 print:p-0">
            {run?.status !== 'locked' && <p className="mb-2 text-center font-bold text-red-600 uppercase">Draft</p>}
            <div className="flex items-start justify-between border-b-2 border-black pb-3">
              <div>
                <p className="text-lg font-bold">{COMPANY.name}</p>
                <p>{COMPANY.address}</p>
              </div>
              <div className="text-right">
                <p className="text-lg font-bold uppercase">Payslip</p>
                <p>{monthLabel}</p>
              </div>
            </div>
            <table className="mt-3 w-full border-collapse">
              <tbody>
                <tr>
                  <td className={td}>Name</td>
                  <td className={`${td} font-semibold`}>{e?.full_name}</td>
                  <td className={td}>Employee code</td>
                  <td className={td}>{e?.emp_code}</td>
                </tr>
                <tr>
                  <td className={td}>Department / designation</td>
                  <td className={td}>
                    {e?.department} {e?.designation ? `/ ${e.designation}` : ''}
                  </td>
                  <td className={td}>Wage type</td>
                  <td className={`${td} capitalize`}>{l.wage_type}</td>
                </tr>
                <tr>
                  <td className={td}>UAN / ESIC</td>
                  <td className={td}>
                    {p?.uan || '—'} / {p?.esic_no || '—'}
                  </td>
                  <td className={td}>Bank a/c</td>
                  <td className={td}>{p?.bank_account ? `${p.bank_name ?? ''} ··${p.bank_account.slice(-4)}` : '—'}</td>
                </tr>
                <tr>
                  <td className={td}>Days in month / paid days</td>
                  <td className={td}>
                    {l.month_days} / {l.paid_days}
                  </td>
                  <td className={td}>Present · absent · OT hrs</td>
                  <td className={td}>
                    {l.present_days} · {l.absent_days} · {l.ot_hours}
                  </td>
                </tr>
              </tbody>
            </table>
            <table className="mt-3 w-full border-collapse">
              <thead>
                <tr className="bg-gray-100">
                  <th className={`${td} text-left`}>Earnings</th>
                  <th className={`${td} text-right`}>Amount</th>
                  <th className={`${td} text-left`}>Deductions</th>
                  <th className={`${td} text-right`}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {[
                  [l.wage_type === 'piece' ? `Piece earning (${l.earned_minutes} SAM)` : 'Basic / wages', l.basic_earning, 'Provident fund', l.pf],
                  ['Overtime', l.ot_amount, 'ESI', l.esi],
                  ['Other earning', l.other_earning, 'Professional tax', l.pt],
                  ['', null, 'Advance recovery', l.advance_deduction],
                  ['', null, 'Other deduction', l.other_deduction],
                ].map((row, i) => (
                  <tr key={i}>
                    <td className={td}>{row[0]}</td>
                    <td className={`${td} text-right`}>{row[1] == null ? '' : r(row[1] as number)}</td>
                    <td className={td}>{row[2]}</td>
                    <td className={`${td} text-right`}>{r(row[3] as number)}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className={td}>Gross earnings</td>
                  <td className={`${td} text-right`}>{r(l.gross)}</td>
                  <td className={td}>Total deductions</td>
                  <td className={`${td} text-right`}>{r(ded)}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-4 text-base font-bold">Net pay: {r(l.net_pay)}</p>
            {l.remarks && <p className="mt-1">Remarks: {l.remarks}</p>}
            <div className="mt-16 flex justify-between">
              <p className="border-t border-black px-6 pt-1">Employee signature</p>
              <p className="border-t border-black px-6 pt-1">Authorised signatory</p>
            </div>
            <p className="mt-4 text-[10px] text-gray-500">Computer-generated payslip.</p>
          </div>
        )
      })}
    </div>
  )
}
