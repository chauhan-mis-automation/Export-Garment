import { AnimatePresence, motion } from 'framer-motion'
import { Bell, CheckCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

type Notification = { id: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }

function ago(ts: string) {
  const s = Math.max(1, Math.round((Date.now() - new Date(ts).getTime()) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}

export const NOTIFICATIONS_REFRESH = 'ag:notifications-refresh'

export default function NotificationBell({ userId, refreshKey }: { userId: string; refreshKey?: string }) {
  const navigate = useNavigate()
  const [items, setItems] = useState<Notification[]>([])
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('notifications')
      .select('id, title, body, link, read_at, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(30)
    if (data) setItems(data)
  }, [userId])

  useEffect(() => {
    load()
    const t = setInterval(load, 60_000)
    window.addEventListener(NOTIFICATIONS_REFRESH, load)
    return () => {
      clearInterval(t)
      window.removeEventListener(NOTIFICATIONS_REFRESH, load)
    }
  }, [load, refreshKey])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const unread = items.filter((n) => !n.read_at).length

  async function openItem(n: Notification) {
    setOpen(false)
    if (!n.read_at) {
      await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id)
      load()
    }
    if (n.link) navigate(n.link)
  }

  async function markAll() {
    const ids = items.filter((n) => !n.read_at).map((n) => n.id)
    if (!ids.length) return
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids)
    load()
  }

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-lg p-2 text-text-muted transition hover:bg-linen-200 hover:text-ink-800"
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
      >
        <Bell size={19} />
        {unread > 0 && (
          <span className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 z-50 mt-2 w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-linen-200"
          >
            <div className="flex items-center justify-between border-b border-linen-200 px-4 py-3">
              <p className="font-display font-semibold text-ink-900">Notifications</p>
              {unread > 0 && (
                <button onClick={markAll} className="flex items-center gap-1 text-xs font-medium text-ink-600 hover:underline">
                  <CheckCheck size={14} /> Mark all read
                </button>
              )}
            </div>
            <ul className="max-h-[60vh] overflow-y-auto">
              {items.length === 0 ? (
                <li className="px-4 py-10 text-center text-sm text-text-muted">No notifications yet.</li>
              ) : (
                items.map((n) => (
                  <li key={n.id}>
                    <button
                      onClick={() => openItem(n)}
                      className={`flex w-full gap-3 border-b border-linen-200 px-4 py-3 text-left transition last:border-0 hover:bg-linen-50 ${n.read_at ? '' : 'bg-ink-50/50'}`}
                    >
                      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-ink-500'}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-text-strong">{n.title}</span>
                        {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-text-muted">{n.body}</span>}
                        <span className="mt-1 block text-[11px] text-text-muted">{ago(n.created_at)}</span>
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
