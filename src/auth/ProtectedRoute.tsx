import { Navigate, Outlet, useLocation } from 'react-router'
import { useSession } from '../lib/auth-client'

/** Wrap routes that require a signed-in user. Redirects to /login otherwise. */
export default function ProtectedRoute() {
  const { data: session, isPending } = useSession()
  const location = useLocation()

  if (isPending) return <div className="auth-loading">Loading…</div>
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <Outlet />
}
