import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export function FullPageLoader() {
  return (
    <div className="grid min-h-screen place-items-center bg-linen-100">
      <div className="h-10 w-10 animate-spin rounded-full border-[3px] border-ink-200 border-t-ink-600" />
    </div>
  )
}

export default function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, profile, loading } = useAuth()
  if (loading) return <FullPageLoader />
  if (!session || !profile) return <Navigate to="/login" replace />
  return <>{children}</>
}
