import { useEffect, useState } from 'react'
import { Link, Navigate, Outlet, useLocation, useParams } from 'react-router'
import PageButton from '../../components/Buttons/PageButton'
import { useSession } from '../../lib/auth-client'
import { restoreProject } from './api'
import { findProjectByKey } from './projectLookup'
import { writeLastProjectId } from './projectPrefs'
import { CurrentProjectContext, useProjects } from './projectsContext'
import './ProjectRoute.scss'

/**
 * The element for /p/:projectKey. Finds the project, redirects a former or lower-case key to the
 * current one, and provides the project to the pages below it.
 */
export default function ProjectRoute() {
  const { projectKey = '' } = useParams()
  const location = useLocation()
  const { projects, loading, error, reload, upsertProject } = useProjects()
  const { data: session } = useSession()
  const userId = session?.user?.id ?? null
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState<string | null>(null)

  const project = findProjectByKey(projects, projectKey)
  const activeId = project && project.archivedAt === null ? project.id : null

  // Remember an active project as the last-used one.
  useEffect(() => {
    if (userId && activeId) writeLastProjectId(userId, activeId)
  }, [userId, activeId])

  if (loading) return <p className="project-route__status" role="status">Loading…</p>
  if (error) {
    return (
      <p className="project-route__error" role="alert">
        <span>Could not load projects: {error}</span>
        <PageButton title="Try again" variant="secondary" onClick={() => void reload()} />
      </p>
    )
  }
  if (!project) {
    return (
      <div className="project-route__missing">
        <p>There&apos;s no project with the key {projectKey.toUpperCase()}.</p>
        <Link to="/projects">Go to Projects</Link>
      </div>
    )
  }
  if (project.key !== projectKey) {
    // A former or lower-case key: keep the page, query and hash.
    const rest = location.pathname.replace(/^\/p\/[^/]+/, '')
    return <Navigate to={`/p/${project.key}${rest}${location.search}${location.hash}`} replace />
  }

  const archived = project.archivedAt !== null

  async function restore() {
    if (restoring || !project) return
    setRestoring(true)
    setRestoreError(null)
    try {
      upsertProject(await restoreProject(project.id))
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Could not restore the project')
    } finally {
      setRestoring(false)
    }
  }

  return (
    <CurrentProjectContext.Provider value={project}>
      {archived && (
        <div className="project-route__banner" role="status">
          <span className="project-route__banner-text">{project.name} is archived, so it&apos;s read-only.</span>
          <PageButton
            title={restoring ? 'Restoring…' : 'Restore'}
            variant="secondary"
            aria-label={`Restore ${project.name}`}
            onClick={() => void restore()}
            disabled={restoring}
          />
          {restoreError && <span className="project-route__banner-error" role="alert">{restoreError}</span>}
        </div>
      )}
      {/* Keyed so the pages start fresh when the project or its archived state changes. */}
      <Outlet key={`${project.id}:${archived ? 'archived' : 'active'}`} />
    </CurrentProjectContext.Provider>
  )
}
