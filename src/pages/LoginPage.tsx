import { AnimatePresence, motion, type Variants } from 'framer-motion'
import { AlertCircle, ArrowRight, Check, Eye, EyeOff, Lock, Scissors, Ship, Shirt, User } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { FullPageLoader } from '../components/ProtectedRoute'
import { useAuth } from '../context/AuthContext'
import { getRememberMe } from '../lib/supabase'
import { BRAND } from '../config/brand'

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08, delayChildren: 0.25 } },
}
const item: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } },
}

const flow = [
  { icon: Shirt, label: 'Order' },
  { icon: Scissors, label: 'Production' },
  { icon: Ship, label: 'Shipment' },
]

export default function LoginPage() {
  const { session, profile, loading, signIn } = useAuth()
  const navigate = useNavigate()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [remember, setRemember] = useState(getRememberMe())
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(() => {
    try {
      if (sessionStorage.getItem('ag_timeout')) {
        sessionStorage.removeItem('ag_timeout')
        return 'You were signed out after a period of inactivity. Please sign in again.'
      }
    } catch {
      /* ignore */
    }
    return null
  })
  const [shakeKey, setShakeKey] = useState(0)

  if (loading) return <FullPageLoader />
  if (session && profile) return <Navigate to="/dashboard" replace />

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!identifier.trim() || !password) {
      setError('Enter both username/email and password.')
      setShakeKey((k) => k + 1)
      return
    }
    setSubmitting(true)
    try {
      await signIn(identifier, password, remember)
      navigate('/dashboard', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.')
      setShakeKey((k) => k + 1)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-linen-100 px-4 py-8 sm:px-6">
      <BackgroundBlobs />

      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 grid w-full max-w-5xl overflow-hidden rounded-[28px] bg-linen-50/90 shadow-[0_30px_80px_-30px_rgb(40_48_112/0.35)] ring-1 ring-linen-200 backdrop-blur lg:grid-cols-[1.05fr_1fr]"
      >
        <BrandPanel />

        {/* ---------- Form ---------- */}
        <div className="flex flex-col justify-center px-6 py-10 sm:px-12 lg:px-14 lg:py-16">
          <motion.div variants={container} initial="hidden" animate="show">
            <motion.p variants={item} className="text-xs font-semibold tracking-[0.18em] text-marigold-600 uppercase">
              Welcome back
            </motion.p>
            <motion.h2 variants={item} className="mt-2 font-display text-3xl font-semibold text-ink-900 sm:text-[34px]">
              Sign in to your ERP
            </motion.h2>
            <motion.p variants={item} className="mt-2 text-sm text-text-muted">
              Sign in with your username or email and password.
            </motion.p>

            <motion.form
              key={shakeKey}
              variants={item}
              animate={shakeKey ? { x: [0, -10, 10, -6, 6, 0] } : undefined}
              transition={{ duration: 0.4 }}
              onSubmit={handleSubmit}
              className="mt-8 space-y-5 pb-2"
              noValidate
            >
              <Field
                id="identifier"
                label="Username or email"
                icon={<User size={18} />}
                value={identifier}
                onChange={(v) => {
                  setIdentifier(v)
                  if (error) setError(null)
                }}
                placeholder="e.g. gaurav"
                autoComplete="username"
                invalid={!!error}
              />

              <Field
                id="password"
                label="Password"
                icon={<Lock size={18} />}
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={(v) => {
                  setPassword(v)
                  if (error) setError(null)
                }}
                placeholder="••••••••"
                autoComplete="current-password"
                invalid={!!error}
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    className="rounded-md p-1 text-text-muted transition hover:text-ink-700 focus-visible:ring-2 focus-visible:ring-ink-400 focus-visible:outline-none"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                }
              />

              <label className="flex w-fit cursor-pointer items-center gap-2.5 text-sm text-text-strong select-none">
                <span className="relative grid h-5 w-5 place-items-center">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="peer h-5 w-5 cursor-pointer appearance-none rounded-md border border-linen-300 bg-white transition checked:border-ink-600 checked:bg-ink-600 focus-visible:ring-4 focus-visible:ring-ink-200 focus-visible:outline-none"
                  />
                  <Check
                    size={14}
                    strokeWidth={3}
                    className="pointer-events-none absolute scale-50 text-white opacity-0 transition peer-checked:scale-100 peer-checked:opacity-100"
                  />
                </span>
                Remember me
              </label>

              <AnimatePresence>
                {error && (
                  <motion.div
                    role="alert"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                      <AlertCircle size={17} className="mt-0.5 shrink-0" />
                      <span>{error}</span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <motion.button
                type="submit"
                disabled={submitting}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                className="group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-ink-700 px-5 py-3.5 text-[15px] font-semibold text-white shadow-[0_10px_24px_-10px_rgb(51_62_140/0.8)] transition-colors hover:bg-ink-800 focus-visible:ring-4 focus-visible:ring-ink-200 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-80"
              >
                <span className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/15 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                {submitting ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Signing in…
                  </>
                ) : (
                  <>
                    Sign in
                    <ArrowRight size={18} className="transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </motion.button>
            </motion.form>

          </motion.div>
        </div>
      </motion.div>
    </div>
  )
}

/* ---------------- Brand panel ---------------- */

function BrandPanel() {
  return (
    <div className="weave relative overflow-hidden bg-ink-700 px-6 py-8 text-white sm:px-10 lg:px-12 lg:py-14">
      {/* soft glows */}
      <div className="pointer-events-none absolute -top-24 -right-20 h-72 w-72 rounded-full bg-ink-500/50 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 -left-16 h-72 w-72 rounded-full bg-marigold-500/25 blur-3xl" />

      <StitchLine />

      <div className="relative flex h-full flex-col">
        <motion.div
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.2, duration: 0.6 }}
          className="flex items-center gap-3"
        >
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-white/12 ring-1 ring-white/25">
            <span className="font-display text-xl font-semibold text-marigold-300">{BRAND.initial}</span>
          </div>
          <div className="leading-tight">
            <p className="font-display text-lg font-semibold">{BRAND.name}</p>
            <p className="text-xs text-ink-100/80">{BRAND.tagline}</p>
          </div>
        </motion.div>

        {/* Big headline — hidden on small phones to keep form above the fold */}
        <div className="mt-10 hidden sm:block lg:mt-auto">
          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35, duration: 0.7 }}
            className="font-display text-3xl leading-[1.15] font-semibold lg:text-[40px]"
          >
            From first enquiry
            <br />
            to <span className="text-marigold-300">final shipment.</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.55, duration: 0.7 }}
            className="mt-4 max-w-sm text-sm leading-relaxed text-ink-100/85"
          >
            Every order, style, material, production stage and carton — on one connected platform.
          </motion.p>

          <div className="mt-8 flex flex-wrap items-center gap-2">
            {flow.map((f, i) => (
              <motion.div
                key={f.label}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.7 + i * 0.15, duration: 0.5 }}
                className="flex items-center gap-2"
              >
                <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium ring-1 ring-white/20">
                  <f.icon size={14} className="text-marigold-300" />
                  {f.label}
                </span>
                {i < flow.length - 1 && <span className="h-px w-4 bg-white/35" />}
              </motion.div>
            ))}
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.1 }}
          className="mt-10 hidden text-[11px] text-ink-100/60 lg:block"
        >
          © {new Date().getFullYear()} {BRAND.name}
        </motion.div>
      </div>
    </div>
  )
}

/* Animated "stitch" running across the panel */
function StitchLine() {
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox="0 0 400 600"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <motion.path
        d="M -20 200 C 120 150, 200 300, 320 230 S 460 330, 420 400"
        fill="none"
        stroke="rgb(242 199 118 / 0.55)"
        strokeWidth="1.6"
        strokeDasharray="7 7"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1, strokeDashoffset: [0, -56] }}
        transition={{
          pathLength: { duration: 2.2, ease: 'easeInOut', delay: 0.3 },
          strokeDashoffset: { duration: 3, repeat: Infinity, ease: 'linear' },
        }}
      />
      <motion.path
        d="M -20 470 C 100 420, 180 560, 300 500 S 440 430, 430 560"
        fill="none"
        stroke="rgb(255 255 255 / 0.22)"
        strokeWidth="1.2"
        strokeDasharray="5 6"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1, strokeDashoffset: [0, 44] }}
        transition={{
          pathLength: { duration: 2.6, ease: 'easeInOut', delay: 0.6 },
          strokeDashoffset: { duration: 4, repeat: Infinity, ease: 'linear' },
        }}
      />
    </svg>
  )
}

/* Slow-floating soft blobs behind the card */
function BackgroundBlobs() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      <motion.div
        className="absolute -top-32 -left-24 h-[420px] w-[420px] rounded-full bg-ink-200/60 blur-3xl"
        animate={{ x: [0, 40, 0], y: [0, 30, 0] }}
        transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute -right-24 -bottom-32 h-[440px] w-[440px] rounded-full bg-marigold-100 blur-3xl"
        animate={{ x: [0, -36, 0], y: [0, -24, 0] }}
        transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute top-1/3 left-1/2 h-64 w-64 rounded-full bg-linen-300/50 blur-3xl"
        animate={{ scale: [1, 1.15, 1] }}
        transition={{ duration: 12, repeat: Infinity, ease: 'easeInOut' }}
      />
    </div>
  )
}

/* ---------------- Input field ---------------- */

type FieldProps = {
  id: string
  label: string
  icon: ReactNode
  value: string
  onChange: (v: string) => void
  placeholder?: string
  type?: string
  autoComplete?: string
  invalid?: boolean
  trailing?: ReactNode
}

function Field({ id, label, icon, value, onChange, placeholder, type = 'text', autoComplete, invalid, trailing }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-text-strong">
        {label}
      </label>
      <div
        className={`group flex items-center gap-2.5 rounded-xl border bg-white px-3.5 transition-all duration-200 focus-within:border-ink-500 focus-within:shadow-[0_0_0_4px_rgb(82_96_191/0.14)] ${
          invalid ? 'border-red-300' : 'border-linen-300 hover:border-ink-200'
        }`}
      >
        <span className="text-text-muted transition-colors group-focus-within:text-ink-600">{icon}</span>
        <input
          id={id}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-invalid={invalid || undefined}
          className="w-full bg-transparent py-3 text-[15px] text-text-strong outline-none placeholder:text-[#b3ad9f]"
        />
        {trailing}
      </div>
    </div>
  )
}
