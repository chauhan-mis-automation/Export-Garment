import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { fetchMyApprovalRights, logSessionEvent } from '../lib/admin'
import { setRememberMe, supabase, type Profile } from '../lib/supabase'

type AuthState = {
  session: Session | null
  profile: Profile | null
  loading: boolean
  /** Approval hierarchy (Admin → Security): kaunse documents ye user approve kar sakta hai */
  rights: string[]
  signIn: (identifier: string, password: string, remember: boolean) => Promise<void>
  signOut: (reason?: 'logout' | 'timeout') => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, username, email, phone, is_active, role:roles(code, name)')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw error
  return data as Profile | null
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [rights, setRights] = useState<string[]>([])

  useEffect(() => {
    if (!profile) return setRights([])
    fetchMyApprovalRights().then((r) => {
      // 011 run nahi hua ho to purana rule: Super Admin + Director
      setRights(r.length || !['super_admin', 'director'].includes(profile.role?.code ?? '') ? r : ['quotation', 'order_amendment'])
    })
  }, [profile])

  useEffect(() => {
    let cancelled = false

    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return
      setSession(data.session)
      if (data.session) {
        try {
          const p = await fetchProfile(data.session.user.id)
          if (!cancelled) setProfile(p && p.is_active ? p : null)
        } catch {
          if (!cancelled) setProfile(null)
        }
      }
      if (!cancelled) setLoading(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      if (!s) setProfile(null)
    })

    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [])

  const signIn = useCallback(async (identifier: string, password: string, remember: boolean) => {
    setRememberMe(remember)
    const id = identifier.trim()
    let email = id

    // Username diya hai to uska email dhoondo
    if (!id.includes('@')) {
      const { data, error } = await supabase.rpc('get_email_by_username', { p_username: id })
      if (error) throw new Error('Could not reach the server. Please try again shortly.')
      if (!data) throw new Error('Incorrect username or password.')
      email = data as string
    }

    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error || !data.session) throw new Error('Incorrect username or password.')

    const p = await fetchProfile(data.session.user.id).catch(() => null)
    if (!p || !p.is_active) {
      await supabase.auth.signOut()
      throw new Error('Your account is inactive. Please contact the admin.')
    }
    setSession(data.session)
    setProfile(p)
    logSessionEvent('login')
  }, [])

  const signOut = useCallback(async (reason: 'logout' | 'timeout' = 'logout') => {
    logSessionEvent(reason)
    await supabase.auth.signOut()
    setSession(null)
    setProfile(null)
  }, [])

  return (
    <AuthContext.Provider value={{ session, profile, loading, rights, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
