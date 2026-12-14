import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'

/* ---------- Toast ---------- */
export type ToastMsg = { type: 'success' | 'error'; text: string } | null

export function useToast() {
  const [toast, setToast] = useState<ToastMsg>(null)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(t)
  }, [toast])
  const show = useCallback((type: 'success' | 'error', text: string) => setToast({ type, text }), [])
  return { toast, show }
}

export function Toast({ toast }: { toast: ToastMsg }) {
  return (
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
  )
}

/* ---------- Error box ---------- */
export function ErrorBox({ text, className = '' }: { text: string | null; className?: string }) {
  return (
    <AnimatePresence>
      {text && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className={`overflow-hidden ${className}`}
          role="alert"
        >
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            <AlertCircle size={17} className="mt-0.5 shrink-0" /> {text}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/* ---------- Form bits ---------- */
export function Field({
  label,
  required,
  hint,
  children,
  className = '',
}: {
  label: string
  required?: boolean
  hint?: string
  children: ReactNode
  className?: string
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-medium text-text-strong">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-text-muted">{hint}</span>}
    </label>
  )
}

export function Card({ title, subtitle, children, action }: { title?: string; subtitle?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200 sm:p-6">
      {(title || action) && (
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            {title && <h3 className="text-xs font-semibold tracking-[0.14em] text-marigold-600 uppercase">{title}</h3>}
            {subtitle && <p className="mt-1 text-sm text-text-muted">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Spinner({ className = 'h-4 w-4 border-white/40 border-t-white' }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-2 ${className}`} />
}
