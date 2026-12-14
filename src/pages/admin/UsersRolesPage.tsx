import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Users as UsersIcon,
  Wand2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { fetchSettings } from '../../lib/admin'
import Modal from '../../components/ui/Modal'
import { useAuth } from '../../context/AuthContext'
import {
  createUser,
  fetchRoles,
  fetchUsers,
  resetPassword,
  updateUser,
  type Role,
  type UserRow,
} from '../../lib/adminUsers'

type Tab = 'users' | 'roles'
type Toast = { type: 'success' | 'error'; text: string } | null

export default function UsersRolesPage() {
  const { profile } = useAuth()
  const [tab, setTab] = useState<Tab>('users')
  const [users, setUsers] = useState<UserRow[]>([])
  const [roles, setRoles] = useState<Role[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [toast, setToast] = useState<Toast>(null)

  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<number | 'all'>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')

  const [formUser, setFormUser] = useState<UserRow | 'new' | null>(null)
  const [pwUser, setPwUser] = useState<UserRow | null>(null)
  const [toggleUser, setToggleUser] = useState<UserRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [u, r] = await Promise.all([fetchUsers(), fetchRoles()])
      setUsers(u)
      setRoles(r)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load data')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(t)
  }, [toast])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role_id !== roleFilter) return false
      if (statusFilter === 'active' && !u.is_active) return false
      if (statusFilter === 'inactive' && u.is_active) return false
      if (!q) return true
      return [u.full_name, u.username, u.email, u.phone ?? ''].some((v) => v.toLowerCase().includes(q))
    })
  }, [users, search, roleFilter, statusFilter])

  const counts = useMemo(() => {
    const m = new Map<number, number>()
    users.forEach((u) => m.set(u.role_id, (m.get(u.role_id) ?? 0) + 1))
    return m
  }, [users])

  const activeCount = users.filter((u) => u.is_active).length

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Users &amp; Roles</h2>
          <p className="mt-1 text-sm text-text-muted">
            {users.length} users · {activeCount} active · {roles.length} roles
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" title="Refresh" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={() => setFormUser('new')} className="btn-primary">
            <Plus size={17} /> Add user
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 rounded-xl bg-linen-200/60 p-1 sm:w-fit">
        {(
          [
            ['users', 'Users', UsersIcon],
            ['roles', 'Roles', ShieldCheck],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`relative flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors sm:flex-none ${
              tab === key ? 'text-ink-800' : 'text-text-muted hover:text-ink-700'
            }`}
          >
            {tab === key && (
              <motion.span layoutId="ur-tab" className="absolute inset-0 rounded-lg bg-white shadow-sm ring-1 ring-linen-200" />
            )}
            <Icon size={16} className="relative" />
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>

      {loadError && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {loadError}
        </div>
      )}

      {tab === 'users' ? (
        <section className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          {/* Toolbar */}
          <div className="flex flex-col gap-3 border-b border-linen-200 p-4 md:flex-row md:items-center">
            <div className="flex flex-1 items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 focus-within:border-ink-500 focus-within:shadow-[0_0_0_4px_rgb(82_96_191/0.12)]">
              <Search size={17} className="text-text-muted" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, username, email or phone…"
                className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-[#b3ad9f]"
              />
            </div>
            <div className="flex gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                className="input-select flex-1 md:w-48"
              >
                <option value="all">All roles</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="input-select flex-1 md:w-36"
              >
                <option value="all">All status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3 p-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-linen-200/60" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-6 py-14 text-center text-sm text-text-muted">No users found.</div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                      <th className="px-5 py-3 font-medium">User</th>
                      <th className="px-5 py-3 font-medium">Username</th>
                      <th className="px-5 py-3 font-medium">Phone</th>
                      <th className="px-5 py-3 font-medium">Role</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((u, i) => (
                      <motion.tr
                        key={u.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.03 }}
                        className="border-t border-linen-200 transition-colors hover:bg-white/70"
                      >
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <Avatar name={u.full_name} active={u.is_active} />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-text-strong">
                                {u.full_name}
                                {u.id === profile?.id && <span className="ml-1.5 text-xs text-text-muted">(you)</span>}
                              </p>
                              <p className="truncate text-xs text-text-muted">{u.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-text-strong">@{u.username}</td>
                        <td className="px-5 py-3 text-text-muted">{u.phone ?? '—'}</td>
                        <td className="px-5 py-3">
                          <RoleBadge code={u.role?.code} name={u.role?.name} />
                        </td>
                        <td className="px-5 py-3">
                          <StatusBadge active={u.is_active} />
                        </td>
                        <td className="px-5 py-3">
                          <RowActions
                            self={u.id === profile?.id}
                            user={u}
                            onEdit={() => setFormUser(u)}
                            onPassword={() => setPwUser(u)}
                            onToggle={() => setToggleUser(u)}
                          />
                        </td>
                      </motion.tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <ul className="divide-y divide-linen-200 md:hidden">
                {filtered.map((u) => (
                  <li key={u.id} className="p-4">
                    <div className="flex items-start gap-3">
                      <Avatar name={u.full_name} active={u.is_active} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-text-strong">
                          {u.full_name}
                          {u.id === profile?.id && <span className="ml-1.5 text-xs text-text-muted">(you)</span>}
                        </p>
                        <p className="truncate text-xs text-text-muted">
                          @{u.username} · {u.email}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <RoleBadge code={u.role?.code} name={u.role?.name} />
                          <StatusBadge active={u.is_active} />
                        </div>
                      </div>
                    </div>
                    <div className="mt-3">
                      <RowActions
                        self={u.id === profile?.id}
                        user={u}
                        onEdit={() => setFormUser(u)}
                        onPassword={() => setPwUser(u)}
                        onToggle={() => setToggleUser(u)}
                        stretch
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      ) : (
        /* Roles tab */
        <motion.div
          initial="hidden"
          animate="show"
          variants={{ hidden: {}, show: { transition: { staggerChildren: 0.03 } } }}
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {roles.map((r) => (
            <motion.button
              key={r.id}
              variants={{ hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0 } }}
              whileHover={{ y: -3 }}
              onClick={() => {
                setRoleFilter(r.id)
                setTab('users')
              }}
              className="rounded-2xl bg-linen-50 p-5 text-left ring-1 ring-linen-200 transition-shadow hover:shadow-[0_12px_30px_-18px_rgb(40_48_112/0.35)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-text-strong">{r.name}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-text-muted">{r.code}</p>
                </div>
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-ink-50 px-2.5 py-1 text-xs font-semibold text-ink-700">
                  <UsersIcon size={13} /> {counts.get(r.id) ?? 0}
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-text-muted">{r.description}</p>
            </motion.button>
          ))}
        </motion.div>
      )}

      {/* Modals */}
      <UserFormModal
        key={formUser === 'new' ? 'new' : formUser?.id ?? 'none'}
        user={formUser}
        roles={roles}
        isSelf={formUser !== 'new' && formUser?.id === profile?.id}
        onClose={() => setFormUser(null)}
        onSaved={(msg) => {
          setFormUser(null)
          setToast({ type: 'success', text: msg })
          load()
        }}
      />
      <ResetPasswordModal
        key={pwUser?.id ?? 'pw-none'}
        user={pwUser}
        onClose={() => setPwUser(null)}
        onDone={() => {
          setToast({ type: 'success', text: `Password changed for ${pwUser?.full_name}` })
          setPwUser(null)
        }}
      />
      <ToggleActiveModal
        user={toggleUser}
        onClose={() => setToggleUser(null)}
        onDone={(msg) => {
          setToggleUser(null)
          setToast({ type: 'success', text: msg })
          load()
        }}
      />

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className={`fixed right-4 bottom-4 left-4 z-[70] flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium shadow-lg sm:left-auto ${
              toast.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
            }`}
          >
            {toast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ================= Small pieces ================= */

function Avatar({ name, active }: { name: string; active: boolean }) {
  const initials = name
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  return (
    <div
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-semibold ring-1 ${
        active ? 'bg-marigold-100 text-marigold-600 ring-marigold-300' : 'bg-linen-200 text-text-muted ring-linen-300'
      }`}
    >
      {initials}
    </div>
  )
}

function RoleBadge({ code, name }: { code?: string; name?: string }) {
  const admin = code === 'super_admin' || code === 'director'
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${
        admin ? 'bg-ink-700 text-white' : 'bg-ink-50 text-ink-700'
      }`}
    >
      {name ?? '—'}
    </span>
  )
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
        active ? 'bg-emerald-50 text-emerald-700' : 'bg-linen-200 text-text-muted'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-text-muted'}`} />
      {active ? 'Active' : 'Inactive'}
    </span>
  )
}

function RowActions({
  user,
  self,
  onEdit,
  onPassword,
  onToggle,
  stretch,
}: {
  user: UserRow
  self: boolean
  onEdit: () => void
  onPassword: () => void
  onToggle: () => void
  stretch?: boolean
}) {
  const cls = `flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${stretch ? 'flex-1 bg-white ring-1 ring-linen-200' : ''}`
  return (
    <div className={`flex gap-1 ${stretch ? '' : 'justify-end'}`}>
      <button onClick={onEdit} className={`${cls} text-ink-700 hover:bg-ink-50`} title="Edit">
        <Pencil size={15} /> {stretch && 'Edit'}
      </button>
      <button onClick={onPassword} className={`${cls} text-marigold-600 hover:bg-marigold-100`} title="Reset password">
        <KeyRound size={15} /> {stretch && 'Password'}
      </button>
      {!self && (
        <button
          onClick={onToggle}
          className={`${cls} ${user.is_active ? 'text-red-600 hover:bg-red-50' : 'text-emerald-700 hover:bg-emerald-50'}`}
          title={user.is_active ? 'Deactivate' : 'Activate'}
        >
          <Power size={15} /> {stretch && (user.is_active ? 'Deactivate' : 'Activate')}
        </button>
      )}
    </div>
  )
}

function FormField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-text-strong">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-text-muted">{hint}</span>}
    </label>
  )
}

function ErrorBox({ text }: { text: string | null }) {
  return (
    <AnimatePresence>
      {text && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="overflow-hidden"
        >
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            <AlertCircle size={17} className="mt-0.5 shrink-0" /> {text}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function generatePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#$'
  const arr = new Uint32Array(10)
  crypto.getRandomValues(arr)
  return Array.from(arr, (n) => chars[n % chars.length]).join('')
}

function PasswordInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false)
  return (
    <div className="flex items-center gap-1 rounded-xl border border-linen-300 bg-white pr-1.5 focus-within:border-ink-500 focus-within:shadow-[0_0_0_4px_rgb(82_96_191/0.12)]">
      <input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="new-password"
        className="w-full bg-transparent px-3.5 py-2.5 text-sm outline-none"
        placeholder="At least 8 characters"
      />
      <button type="button" onClick={() => setShow((s) => !s)} className="rounded-md p-1.5 text-text-muted hover:text-ink-700" aria-label="Show password">
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
      <button
        type="button"
        onClick={() => {
          onChange(generatePassword())
          setShow(true)
        }}
        className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-ink-700 hover:bg-ink-50"
        title="Generate password"
      >
        <Wand2 size={14} /> Generate
      </button>
    </div>
  )
}

/* ================= Add / Edit modal ================= */

function UserFormModal({
  user,
  roles,
  isSelf,
  onClose,
  onSaved,
}: {
  user: UserRow | 'new' | null
  roles: Role[]
  isSelf: boolean
  onClose: () => void
  onSaved: (msg: string) => void
}) {
  const isNew = user === 'new'
  const existing = user && user !== 'new' ? user : null
  const [fullName, setFullName] = useState(existing?.full_name ?? '')
  const [username, setUsername] = useState(existing?.username ?? '')
  const [email, setEmail] = useState(existing?.email ?? '')
  const [phone, setPhone] = useState(existing?.phone ?? '')
  const [roleId, setRoleId] = useState<number | ''>(existing?.role_id ?? '')
  const [password, setPassword] = useState('')
  const minPw = useMinPassword()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!fullName.trim()) return setError('Enter the full name.')
    if (!/^[a-z0-9._]{3,30}$/.test(username.trim().toLowerCase()))
      return setError('Username must be 3–30 characters: only a-z, 0-9, dot or underscore.')
    if (isNew && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email.')
    if (!roleId) return setError('Select a role.')
    if (isNew && password.length < minPw) return setError(`Password must be at least ${minPw} characters (Admin → Security).`)

    setSaving(true)
    try {
      if (isNew) {
        await createUser({
          full_name: fullName.trim(),
          username: username.trim().toLowerCase(),
          email: email.trim().toLowerCase(),
          phone: phone.trim() || null,
          password,
          role_id: Number(roleId),
        })
        onSaved(`Account created for ${fullName.trim()}`)
      } else if (existing) {
        await updateUser(existing.id, {
          full_name: fullName.trim(),
          username: username.trim().toLowerCase(),
          phone: phone.trim() || null,
          role_id: Number(roleId),
        })
        onSaved('Changes saved')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={user !== null}
      onClose={onClose}
      title={isNew ? 'Add new user' : 'Edit user'}
      subtitle={isNew ? 'The user can sign in immediately — no email verification.' : existing?.email}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" form="user-form" disabled={saving} className="btn-primary">
            {saving && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
            {isNew ? 'Create user' : 'Save changes'}
          </button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} className="space-y-4" noValidate>
        <FormField label="Full name">
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="input" placeholder="e.g. Rahul Sharma" />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Username" hint="Used to sign in. a-z, 0-9, . _">
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))}
              className="input"
              placeholder="rahul"
            />
          </FormField>
          <FormField label="Phone" hint="Optional">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className="input" placeholder="98xxxxxxxx" inputMode="tel" />
          </FormField>
        </div>
        <FormField label="Email" hint={isNew ? undefined : 'Email cannot be changed later'}>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={!isNew}
            className="input disabled:cursor-not-allowed disabled:bg-linen-100 disabled:text-text-muted"
            placeholder="rahul@company.com"
            type="email"
          />
        </FormField>
        <FormField label="Role" hint={isSelf ? 'You cannot change your own role' : undefined}>
          <select
            value={roleId}
            onChange={(e) => setRoleId(e.target.value ? Number(e.target.value) : '')}
            disabled={isSelf}
            className="input-select w-full disabled:cursor-not-allowed disabled:bg-linen-100"
          >
            <option value="">Select role…</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </FormField>
        {isNew && (
          <FormField label="Password" hint="Share this password with the user. You can change it later with 'Reset password'.">
            <PasswordInput value={password} onChange={setPassword} />
          </FormField>
        )}
        <ErrorBox text={error} />
      </form>
    </Modal>
  )
}

/** Password policy (Admin → Security) */
function useMinPassword() {
  const [n, setN] = useState(8)
  useEffect(() => {
    fetchSettings().then((s) => setN(s.password_min_length))
  }, [])
  return n
}

/* ================= Reset password modal ================= */

function ResetPasswordModal({ user, onClose, onDone }: { user: UserRow | null; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('')
  const minPw = useMinPassword()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!user) return
    if (password.length < minPw) return setError(`Password must be at least ${minPw} characters (Admin → Security).`)
    setSaving(true)
    setError(null)
    try {
      await resetPassword(user.id, password)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={!!user}
      onClose={onClose}
      title="Reset password"
      subtitle={user ? `${user.full_name} (@${user.username})` : undefined}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" form="pw-form" disabled={saving} className="btn-primary">
            {saving && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
            Set password
          </button>
        </>
      }
    >
      <form id="pw-form" onSubmit={submit} noValidate>
        <FormField label="New password" hint="Share the new password with the user.">
          <PasswordInput value={password} onChange={setPassword} />
        </FormField>
        <ErrorBox text={error} />
      </form>
    </Modal>
  )
}

/* ================= Activate / Deactivate modal ================= */

function ToggleActiveModal({ user, onClose, onDone }: { user: UserRow | null; onClose: () => void; onDone: (msg: string) => void }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const deactivate = !!user?.is_active

  async function confirm() {
    if (!user) return
    setSaving(true)
    setError(null)
    try {
      await updateUser(user.id, { is_active: !user.is_active })
      onDone(deactivate ? `${user.full_name} deactivated` : `${user.full_name} activated`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change status')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={!!user}
      onClose={() => {
        setError(null)
        onClose()
      }}
      title={deactivate ? 'Deactivate user?' : 'Activate user?'}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={confirm}
            disabled={saving}
            className={deactivate ? 'btn-primary !bg-red-600 hover:!bg-red-700' : 'btn-primary !bg-emerald-600 hover:!bg-emerald-700'}
          >
            {saving && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
            {deactivate ? 'Deactivate' : 'Activate'}
          </button>
        </>
      }
    >
      <p className="text-sm text-text-strong">
        {deactivate ? (
          <>
            <b>{user?.full_name}</b> will no longer be able to sign in. Their data stays in the system and you can reactivate them any time.
          </>
        ) : (
          <>
            <b>{user?.full_name}</b> will be able to sign in again.
          </>
        )}
      </p>
      <ErrorBox text={error} />
    </Modal>
  )
}
