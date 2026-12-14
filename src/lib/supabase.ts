import { createClient, type SupportedStorage } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

if (!url || !key) {
  throw new Error(
    'Supabase env missing: add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the .env file (see .env.example).',
  )
}

/* ---------- Remember me ----------
 * ON  -> session localStorage mein (browser band karke kholne par bhi login rahega)
 * OFF -> session sessionStorage mein (browser/tab band hote hi logout)
 */
const REMEMBER_KEY = 'ag_remember_me'

export function getRememberMe(): boolean {
  try {
    return localStorage.getItem(REMEMBER_KEY) !== 'false'
  } catch {
    return true
  }
}

export function setRememberMe(value: boolean) {
  try {
    localStorage.setItem(REMEMBER_KEY, String(value))
  } catch {
    /* ignore */
  }
}

const authStorage: SupportedStorage = {
  getItem: (k) => {
    try {
      return localStorage.getItem(k) ?? sessionStorage.getItem(k)
    } catch {
      return null
    }
  },
  setItem: (k, v) => {
    try {
      if (getRememberMe()) {
        localStorage.setItem(k, v)
        sessionStorage.removeItem(k)
      } else {
        sessionStorage.setItem(k, v)
        localStorage.removeItem(k)
      }
    } catch {
      /* ignore */
    }
  },
  removeItem: (k) => {
    try {
      localStorage.removeItem(k)
      sessionStorage.removeItem(k)
    } catch {
      /* ignore */
    }
  },
}

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, storage: authStorage },
})

export type Profile = {
  id: string
  full_name: string
  username: string
  email: string
  phone: string | null
  is_active: boolean
  role: { code: string; name: string } | null
}

/** Module 17: document access history (kisne kab file kholi / download ki) — fire and forget */
export function logDocAccess(bucket: string, path: string, name: string, download: boolean) {
  void supabase.rpc('log_document_access', { p_bucket: bucket, p_path: path, p_name: name, p_action: download ? 'download' : 'view' }).then(
    () => undefined,
    () => undefined,
  )
}
