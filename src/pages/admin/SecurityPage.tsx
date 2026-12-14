import { motion } from 'framer-motion'
import { AlertCircle, Check, CheckCircle2, Database, Download, KeyRound, ShieldCheck, Timer } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Card, ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { allNavItems, canSee } from '../../config/nav'
import {
  DEFAULT_SETTINGS,
  EXPORT_TABLES,
  exportTable,
  fetchApprovalMatrix,
  fetchErrorLogs,
  fetchSettings,
  resolveError,
  saveApprovalLimit,
  saveApprovalRoles,
  saveSettings,
  type ApprovalRule,
  type ErrorLog,
  type Settings,
} from '../../lib/admin'
import { supabase } from '../../lib/supabase'

type Tab = 'approvals' | 'access' | 'policy' | 'export' | 'errors' | 'backup'
type Role = { code: string; name: string }

/** PDF Page 11 — Module 20: Admin, Security & Audit (Super Admin) */
export default function SecurityPage() {
  const [tab, setTab] = useState<Tab>('approvals')
  const [roles, setRoles] = useState<Role[]>([])
  const { toast, show } = useToast()
  useEffect(() => {
    supabase
      .from('roles')
      .select('code, name')
      .order('id')
      .then(({ data }) => setRoles(data ?? []))
  }, [])

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold text-ink-900">Security & approvals</h2>
        <p className="mt-1 text-sm text-text-muted">Approval hierarchy, role access, password & session policy, data export, error logs and backups.</p>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-linen-200">
        {(
          [
            ['approvals', 'Approval hierarchy'],
            ['access', 'Role access matrix'],
            ['policy', 'Password & session'],
            ['export', 'Data export'],
            ['errors', 'Error logs'],
            ['backup', 'Backup & retention'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`relative shrink-0 px-3 py-2.5 text-sm font-medium ${tab === k ? 'text-ink-800' : 'text-text-muted hover:text-ink-700'}`}>
            {l}
            {tab === k && <motion.span layoutId="sec-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink-600" />}
          </button>
        ))}
      </div>
      {tab === 'approvals' && <ApprovalsTab roles={roles} onSaved={(m) => show('success', m)} />}
      {tab === 'access' && <AccessTab roles={roles} />}
      {tab === 'policy' && <PolicyTab onSaved={(m) => show('success', m)} />}
      {tab === 'export' && <ExportTab onDone={(m, ok) => show(ok ? 'success' : 'error', m)} />}
      {tab === 'errors' && <ErrorsTab />}
      {tab === 'backup' && <BackupTab onSaved={(m) => show('success', m)} />}
      <Toast toast={toast} />
    </div>
  )
}

/* ---------- Approval hierarchy ---------- */
function ApprovalsTab({ roles, onSaved }: { roles: Role[]; onSaved: (m: string) => void }) {
  const [rules, setRules] = useState<ApprovalRule[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const load = useCallback(() => {
    fetchApprovalMatrix()
      .then(setRules)
      .catch((e) => setErr(/approval_matrix/.test(e.message) ? 'Run migration 011 in Supabase first.' : e.message))
  }, [])
  useEffect(load, [load])
  const pickable = roles.filter((r) => r.code !== 'super_admin')

  async function toggle(rule: ApprovalRule, code: string) {
    const next = rule.approver_roles.includes(code) ? rule.approver_roles.filter((x) => x !== code) : [...rule.approver_roles, code]
    setBusy(rule.doc_type)
    setErr(null)
    try {
      await saveApprovalRoles(rule.doc_type, next)
      setRules((x) => x?.map((r) => (r.doc_type === rule.doc_type ? { ...r, approver_roles: next } : r)) ?? null)
      onSaved(`${rule.label}: approvers updated`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card title="Who can approve what" subtitle="Super Admin can always approve. Approvers get the notification and see the approval badge in the sidebar.">
      <ErrorBox text={err} className="mb-4" />
      {!rules ? (
        !err && <Spinner className="h-5 w-5 border-ink-200 border-t-ink-600" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-xs text-text-muted">
                <th className="py-2 pr-3 font-medium">Document</th>
                {pickable.map((r) => (
                  <th key={r.code} className="px-1 py-2 text-center text-[11px] font-medium" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', height: 120 }}>
                    {r.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.doc_type} className="border-t border-linen-200">
                  <td className="py-2.5 pr-3">
                    <p className="font-medium text-text-strong">{rule.label}</p>
                    <p className={`text-xs ${rule.is_live ? 'text-emerald-700' : 'text-text-muted'}`}>{rule.is_live ? 'Live now' : 'Applies when that module is built'}</p>
                    {rule.max_amount != null && (
                      <label className="mt-1 flex items-center gap-1 text-xs text-text-muted">
                        Up to ₹
                        <input
                          type="number"
                          min={1}
                          defaultValue={rule.max_amount}
                          onBlur={async (e) => {
                            const v = Number(e.target.value)
                            if (v === rule.max_amount) return
                            try {
                              await saveApprovalLimit(rule.doc_type, v)
                              setRules((x) => x?.map((r) => (r.doc_type === rule.doc_type ? { ...r, max_amount: v } : r)) ?? null)
                              onSaved(`${rule.label}: limit ₹${v.toLocaleString('en-IN')}`)
                            } catch (err) {
                              alert(err instanceof Error ? err.message : 'Failed')
                            }
                          }}
                          className="input !w-28 !px-2 !py-0.5 text-xs"
                        />
                        <span>(above → Purchase order rule)</span>
                      </label>
                    )}
                  </td>
                  {pickable.map((r) => {
                    const on = rule.approver_roles.includes(r.code)
                    return (
                      <td key={r.code} className="px-1 py-2.5 text-center">
                        <button
                          disabled={busy !== null}
                          onClick={() => toggle(rule, r.code)}
                          aria-label={`${r.name} approves ${rule.label}`}
                          className={`grid h-7 w-7 place-items-center rounded-lg ring-1 transition ${on ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-white text-transparent ring-linen-300 hover:ring-ink-300'}`}
                        >
                          {busy === rule.doc_type ? <Spinner className="h-3 w-3 border-white/40 border-t-white" /> : <Check size={14} />}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/* ---------- Role access matrix (read-only, from the app's menu rules) ---------- */
function AccessTab({ roles }: { roles: Role[] }) {
  const items = allNavItems.filter((i) => i.path !== '/dashboard')
  return (
    <Card
      title="Role access matrix"
      subtitle="Which screens each role can open (PDF page 13). Data inside every screen is also protected in the database (row-level security), so a role cannot read records it is not allowed to, even through the API."
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-xs">
          <thead>
            <tr className="text-left text-text-muted">
              <th className="py-2 pr-3 font-medium">Role</th>
              {items.map((i) => (
                <th key={i.path} className="px-1 py-2 text-center font-medium" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', height: 130 }}>
                  {i.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r.code} className="border-t border-linen-200">
                <td className="py-2 pr-3 text-sm font-medium whitespace-nowrap text-text-strong">{r.name}</td>
                {items.map((i) => (
                  <td key={i.path} className="px-1 py-2 text-center">
                    {canSee(i, r.code) ? <CheckCircle2 size={15} className="mx-auto text-emerald-600" aria-label="Allowed" /> : <span className="text-linen-400">·</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-text-muted">Users & Roles, Audit log and Security are Super Admin screens (Director can read the audit log). Change a user’s role in Admin → Users & Roles.</p>
    </Card>
  )
}

/* ---------- Password & session ---------- */
function PolicyTab({ onSaved }: { onSaved: (m: string) => void }) {
  const [s, setS] = useState<Settings | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    fetchSettings(true).then(setS)
  }, [])
  if (!s) return <Spinner className="h-5 w-5 border-ink-200 border-t-ink-600" />
  async function save() {
    if (!s) return
    setErr(null)
    if (s.password_min_length < 6 || s.password_min_length > 64) return setErr('Minimum password length must be between 6 and 64.')
    if (s.session_idle_minutes < 5 || s.session_idle_minutes > 1440) return setErr('Idle logout must be between 5 and 1440 minutes.')
    setBusy(true)
    try {
      await saveSettings(s)
      onSaved('Policy saved')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Password policy">
        <div className="flex items-start gap-3">
          <KeyRound className="mt-1 shrink-0 text-ink-600" size={20} />
          <Field label="Minimum password length" hint="Checked when the Super Admin creates a user or resets a password">
            <input type="number" min={6} max={64} value={s.password_min_length} onChange={(e) => setS({ ...s, password_min_length: Number(e.target.value) })} className="input w-32" />
          </Field>
        </div>
        <p className="mt-4 rounded-xl bg-marigold-100 px-3 py-2 text-xs text-marigold-600">
          Also set the same number in Supabase → Authentication → Providers → Email → “Minimum password length”, so the server enforces it too.
        </p>
      </Card>
      <Card title="Session policy">
        <div className="flex items-start gap-3">
          <Timer className="mt-1 shrink-0 text-ink-600" size={20} />
          <Field label="Sign out after inactivity (minutes)" hint="No mouse, keyboard or touch for this long → the user is signed out. Logins, logouts and auto-logouts are recorded in the audit log.">
            <input type="number" min={5} max={1440} value={s.session_idle_minutes} onChange={(e) => setS({ ...s, session_idle_minutes: Number(e.target.value) })} className="input w-32" />
          </Field>
        </div>
        <p className="mt-4 text-xs text-text-muted">Deactivating a user in Users & Roles blocks their next login immediately.</p>
      </Card>
      <div className="lg:col-span-2">
        <ErrorBox text={err} className="mb-3" />
        <button onClick={save} disabled={busy} className="btn-primary">
          {busy ? <Spinner /> : <ShieldCheck size={16} />} Save policy
        </button>
      </div>
    </div>
  )
}

/* ---------- Data export ---------- */
function ExportTab({ onDone }: { onDone: (m: string, ok: boolean) => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  async function go(t: string, l: string) {
    setBusy(t)
    try {
      const n = await exportTable(t, l)
      onDone(`${l}: ${n} rows exported`, true)
    } catch (e) {
      onDone(e instanceof Error ? e.message : 'Export failed', false)
    } finally {
      setBusy(null)
    }
  }
  return (
    <Card title="Data export" subtitle="Your company owns its data. Download any table as CSV (opens in Excel). Every export is recorded in the audit log.">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {EXPORT_TABLES.map((t) => (
          <button key={t.table} onClick={() => go(t.table, t.label)} disabled={busy !== null} className="flex items-center gap-3 rounded-xl bg-white p-3 text-left text-sm ring-1 ring-linen-200 hover:ring-ink-200">
            {busy === t.table ? <Spinner className="h-4 w-4 border-ink-200 border-t-ink-600" /> : <Download size={16} className="text-ink-600" />}
            <span className="font-medium text-text-strong">{t.label}</span>
          </button>
        ))}
      </div>
      <p className="mt-4 text-xs text-text-muted">Uploaded files (tech packs, POs, photos) stay in private storage; download them from Documents.</p>
    </Card>
  )
}

/* ---------- Error logs ---------- */
function ErrorsTab() {
  const [rows, setRows] = useState<ErrorLog[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [showResolved, setShowResolved] = useState(false)
  const load = useCallback(() => {
    fetchErrorLogs()
      .then(setRows)
      .catch((e) => setErr(/error_logs/.test(e.message) ? 'Run migration 011 in Supabase first.' : e.message))
  }, [])
  useEffect(load, [load])
  const list = (rows ?? []).filter((r) => showResolved || !r.resolved)
  return (
    <Card
      title="Error logs"
      subtitle="Screen errors users hit are recorded automatically, with page and browser, so support can fix them."
      action={
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Show resolved
        </label>
      }
    >
      <ErrorBox text={err} className="mb-3" />
      {rows && list.length === 0 && (
        <p className="flex items-center gap-2 text-sm text-emerald-700">
          <CheckCircle2 size={16} /> No open errors.
        </p>
      )}
      <ul className="space-y-2">
        {list.map((r) => (
          <li key={r.id} className={`rounded-xl bg-white p-3 ring-1 ring-linen-200 ${r.resolved ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-start gap-2">
              <AlertCircle size={16} className="mt-0.5 text-red-600" />
              <p className="min-w-0 flex-1 text-sm font-medium break-words text-text-strong">{r.message}</p>
              <button
                onClick={async () => {
                  await resolveError(r.id, !r.resolved)
                  load()
                }}
                className="btn-ghost !py-1 text-xs"
              >
                {r.resolved ? 'Reopen' : 'Mark resolved'}
              </button>
            </div>
            <p className="mt-1 text-xs text-text-muted">
              {new Date(r.created_at).toLocaleString('en-IN')} · {r.user?.full_name ?? '—'} · {r.page}
            </p>
            {r.stack && (
              <details className="mt-1">
                <summary className="cursor-pointer text-xs text-ink-700">Technical details</summary>
                <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-linen-100 p-2 text-[11px] whitespace-pre-wrap">{r.stack}</pre>
              </details>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

/* ---------- Backup & retention ---------- */
function BackupTab({ onSaved }: { onSaved: (m: string) => void }) {
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    fetchSettings(true).then(setS)
  }, [])
  async function save() {
    setBusy(true)
    setErr(null)
    try {
      if (s.audit_retention_days < 90) throw new Error('Keep audit history for at least 90 days.')
      await saveSettings(s)
      onSaved('Retention saved')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Retention policy" subtitle="Older log entries are removed automatically every Sunday night (needs pg_cron).">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Audit & file-access history (days)">
            <input type="number" min={90} value={s.audit_retention_days} onChange={(e) => setS({ ...s, audit_retention_days: Number(e.target.value) })} className="input" />
          </Field>
          <Field label="Error logs (days)">
            <input type="number" min={7} value={s.error_log_retention_days} onChange={(e) => setS({ ...s, error_log_retention_days: Number(e.target.value) })} className="input" />
          </Field>
        </div>
        <p className="mt-3 text-xs text-text-muted">Business records (orders, samples, buyers, files) are never deleted automatically.</p>
        <ErrorBox text={err} className="mt-3" />
        <button onClick={save} disabled={busy} className="btn-primary mt-4">
          {busy && <Spinner />} Save retention
        </button>
      </Card>
      <Card title="Backup & recovery checklist">
        <ul className="space-y-3 text-sm text-text-strong">
          {[
            ['Daily database backups', 'Supabase → Project Settings → Database → Backups. Daily backups are included on paid plans; Point-in-time recovery is an add-on.'],
            ['Monthly recovery test', 'Restore the latest backup into a separate test project and open a few orders; record the test date in your IT register.'],
            ['Monthly data export', 'Use the Data export tab and keep the CSVs on the company drive.'],
            ['File storage', 'Tech packs, POs and photos are in private buckets; links expire after 1 hour and every open is logged.'],
            ['Separate environments', 'Use one Supabase project for testing and another for live data. Never share the secret / service-role key.'],
          ].map(([t, d]) => (
            <li key={t} className="flex gap-3">
              <Database size={17} className="mt-0.5 shrink-0 text-ink-600" />
              <span>
                <b>{t}.</b> <span className="text-text-muted">{d}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
