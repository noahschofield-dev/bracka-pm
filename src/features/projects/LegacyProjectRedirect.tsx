import { Navigate, useLocation } from 'react-router'
import PageButton from '../../components/Buttons/PageButton'
import { useSession } from '../../lib/auth-client'
import { pickDefaultProject } from './projectLookup'
import { readLastProjectId } from './projectPrefs'
import { useProjects } from './projectsContext'

/** The old /boards and /list URLs: send people to the last-used project's page, or to /projects. */
export default function LegacyProjectRedirect({ page }: { page: 'board' | 'list' }) {
  const { projects, loading, error, reload } = useProjects()
  const { data: session } = useSession()
  const location = useLocation()

  if (loading) return <p role="status">Loading…</p>
  if (error) {
    return (
      <p role="alert">
        <span>Could not load projects: {error}</span>
        <PageButton title="Try again" variant="secondary" onClick={() => void reload()} />
      </p>
    )
  }
  const userId = session?.user?.id
  const target = pickDefaultProject(projects, userId ? readLastProjectId(userId) : null)
  const to = target ? `/p/${target.key}/${page}${location.search}` : '/projects'
  return <Navigate to={to} replace />
}
