import { AnimatePresence, motion } from 'framer-motion'
import { ChevronsLeft, LogOut, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { allNavItems, canSee, navGroups } from '../config/nav'
import { useAuth } from '../context/AuthContext'
import { ENQUIRY_EDIT_ROLES } from '../lib/enquiries'
import { FOLLOWUPS_CHANGED, countMyDueFollowups } from '../lib/followups'
import { ORDERS_CHANGED, countPendingAmendments } from '../lib/orders'
import { fetchSettings } from '../lib/admin'
import { SAMPLES_CHANGED, SAMPLE_VIEW_ROLES, countOverdueSamples, runOverdueChecks } from '../lib/samples'
import { QUOTES_CHANGED, countPendingApprovals } from '../lib/quotations'
import NotificationBell from '../components/NotificationBell'
import { BRAND } from '../config/brand'

const COLLAPSE_KEY = 'ag_sidebar_collapsed'

export default function AppLayout() {
  const { profile, signOut, rights } = useAuth()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === 'true'
    } catch {
      return false
    }
  })

  useEffect(() => setMobileOpen(false), [location.pathname])

  // Follow-ups badge (aaj + overdue)
  const [dueCount, setDueCount] = useState(0)
  useEffect(() => {
    if (!profile || !ENQUIRY_EDIT_ROLES.includes(profile.role?.code ?? '')) return
    const refresh = () => countMyDueFollowups(profile.id).then(setDueCount)
    refresh()
    window.addEventListener(FOLLOWUPS_CHANGED, refresh)
    return () => window.removeEventListener(FOLLOWUPS_CHANGED, refresh)
  }, [profile, location.pathname])
  // Quotations badge: approval ke liye pending (sirf Director / Super Admin)
  const [approvals, setApprovals] = useState(0)
  const [amendments, setAmendments] = useState(0)
  useEffect(() => {
    if (!profile || !rights.length) return
    const refresh = () => {
      if (rights.includes('quotation')) countPendingApprovals().then(setApprovals)
      if (rights.includes('order_amendment')) countPendingAmendments().then(setAmendments)
    }
    refresh()
    window.addEventListener(QUOTES_CHANGED, refresh)
    window.addEventListener(ORDERS_CHANGED, refresh)
    return () => {
      window.removeEventListener(QUOTES_CHANGED, refresh)
      window.removeEventListener(ORDERS_CHANGED, refresh)
    }
  }, [profile, rights, location.pathname])
  // Sampling badge: buyer approval overdue (PDF p.12 alert)
  const [samplesOverdue, setSamplesOverdue] = useState(0)
  useEffect(() => {
    if (!profile || !SAMPLE_VIEW_ROLES.includes(profile.role?.code ?? '')) return
    const refresh = () => countOverdueSamples().then(setSamplesOverdue)
    refresh()
    window.addEventListener(SAMPLES_CHANGED, refresh)
    return () => window.removeEventListener(SAMPLES_CHANGED, refresh)
  }, [profile, location.pathname])
  // Session policy (Admin → Security): itne minute koi activity nahi → logout
  useEffect(() => {
    if (!profile) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let minutes = 0
    const reset = () => {
      if (!minutes) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        try {
          sessionStorage.setItem('ag_timeout', '1')
        } catch {
          /* ignore */
        }
        signOut('timeout')
      }, minutes * 60000)
    }
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart'] as const
    fetchSettings().then((s) => {
      minutes = s.session_idle_minutes
      reset()
    })
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }))
    return () => {
      if (timer) clearTimeout(timer)
      events.forEach((e) => window.removeEventListener(e, reset))
    }
  }, [profile, signOut])
  // Overdue alerts (agar pg_cron nahi hai to bhi) — login ke baad ek baar
  useEffect(() => {
    if (profile) runOverdueChecks().catch(() => undefined)
  }, [profile])
  const badges = { followups: dueCount, approvals, amendments, samples: samplesOverdue }

  function toggleCollapse() {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, String(!c))
      } catch {
        /* ignore */
      }
      return !c
    })
  }

  const current = allNavItems.find((i) => location.pathname.startsWith(i.path))
  const initials = (profile?.full_name ?? '?')
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <div className="flex min-h-screen bg-linen-100">
      {/* Desktop sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 84 : 268 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="sticky top-0 hidden h-screen shrink-0 lg:block print:!hidden"
      >
        <SidebarContent collapsed={collapsed} roleCode={profile?.role?.code} onToggle={toggleCollapse} badges={badges} />
      </motion.aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 z-40 bg-ink-900/35 backdrop-blur-[2px] lg:hidden"
            />
            <motion.aside
              initial={{ x: -300 }}
              animate={{ x: 0 }}
              exit={{ x: -300 }}
              transition={{ type: 'spring', stiffness: 320, damping: 34 }}
              className="fixed inset-y-0 left-0 z-50 w-[272px] lg:hidden"
            >
              <SidebarContent collapsed={false} roleCode={profile?.role?.code} onClose={() => setMobileOpen(false)} badges={badges} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 print:hidden items-center gap-3 border-b border-linen-200 bg-linen-50/85 px-4 backdrop-blur sm:px-6">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-2 text-text-muted transition hover:bg-linen-200 hover:text-ink-800 lg:hidden"
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
          <h1 className="truncate font-display text-lg font-semibold text-ink-900">{current?.label ?? BRAND.name}</h1>

          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-sm font-semibold text-text-strong">{profile?.full_name}</p>
              <p className="text-xs text-text-muted">{profile?.role?.name}</p>
            </div>
            {profile && <NotificationBell userId={profile.id} refreshKey={location.pathname} />}
            <div className="grid h-9 w-9 place-items-center rounded-full bg-marigold-100 text-sm font-semibold text-marigold-600 ring-1 ring-marigold-300">
              {initials}
            </div>
            <button
              onClick={() => signOut()}
              className="rounded-lg p-2 text-text-muted transition hover:bg-linen-200 hover:text-ink-800"
              aria-label="Logout"
              title="Logout"
            >
              <LogOut size={18} />
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25 }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  )
}

function SidebarContent({
  collapsed,
  roleCode,
  onToggle,
  onClose,
  badges = {},
}: {
  collapsed: boolean
  roleCode?: string
  onToggle?: () => void
  onClose?: () => void
  badges?: Record<string, number>
}) {
  return (
    <div className="weave flex h-full flex-col bg-ink-800 text-ink-100">
      {/* Brand */}
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-5">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10 ring-1 ring-white/20">
          <span className="font-display text-lg font-semibold text-marigold-300">{BRAND.initial}</span>
        </div>
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <p className="truncate font-display font-semibold text-white">{BRAND.name}</p>
            <p className="truncate text-[11px] text-ink-200">{BRAND.tagline}</p>
          </div>
        )}
        {onClose && (
          <button onClick={onClose} className="ml-auto rounded-md p-1.5 text-ink-200 hover:bg-white/10" aria-label="Close menu">
            <X size={18} />
          </button>
        )}
      </div>

      {/* Links */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-5 [scrollbar-width:thin]">
        {navGroups.map((group, gi) => {
          const items = group.items.filter((i) => canSee(i, roleCode))
          if (!items.length) return null
          return (
            <div key={gi}>
              {group.title &&
                (collapsed ? (
                  <div className="mx-auto mb-2 h-px w-8 bg-white/15" />
                ) : (
                  <p className="mb-1.5 px-3 text-[10.5px] font-semibold tracking-[0.14em] text-ink-200/70 uppercase">
                    {group.title}
                  </p>
                ))}
              <ul className="space-y-0.5">
                {items.map((item) => (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        `group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13.5px] font-medium transition-colors ${
                          collapsed ? 'justify-center' : ''
                        } ${isActive ? 'text-white' : 'text-ink-100/80 hover:bg-white/[0.07] hover:text-white'}`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && (
                            <motion.span
                              layoutId={onClose ? 'nav-active-m' : 'nav-active'}
                              className="absolute inset-0 rounded-lg bg-white/12 ring-1 ring-white/15"
                              transition={{ type: 'spring', stiffness: 400, damping: 34 }}
                            />
                          )}
                          {isActive && (
                            <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-marigold-400" />
                          )}
                          <item.icon
                            size={18}
                            className={`relative shrink-0 ${isActive ? 'text-marigold-300' : 'text-ink-200 group-hover:text-white'}`}
                          />
                          {!collapsed && <span className="relative truncate">{item.label}</span>}
                          {item.badge && (badges[item.badge] ?? 0) > 0 && (
                            <span
                              className={`relative grid min-w-5 place-items-center rounded-full bg-marigold-400 px-1.5 text-[11px] font-bold text-ink-900 ${
                                collapsed ? 'absolute top-1 right-1 h-4 min-w-4 px-1 text-[10px]' : 'ml-auto h-5'
                              }`}
                            >
                              {badges[item.badge]}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </nav>

      {onToggle && (
        <button
          onClick={onToggle}
          className="flex h-12 shrink-0 items-center gap-3 border-t border-white/10 px-6 text-xs font-medium text-ink-200 transition hover:bg-white/[0.06] hover:text-white"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <motion.span animate={{ rotate: collapsed ? 180 : 0 }} className="shrink-0">
            <ChevronsLeft size={18} />
          </motion.span>
          {!collapsed && 'Collapse'}
        </button>
      )}
    </div>
  )
}
