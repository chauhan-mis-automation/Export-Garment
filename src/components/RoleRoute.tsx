import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

/** Sirf diye gaye roles is page ko khol sakte hain, baaki dashboard par wapas */
export default function RoleRoute({ allow, children }: { allow: string[]; children: ReactNode }) {
  const { profile } = useAuth()
  if (!profile?.role || !allow.includes(profile.role.code)) return <Navigate to="/dashboard" replace />
  return <>{children}</>
}
