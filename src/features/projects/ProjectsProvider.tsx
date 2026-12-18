import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Project } from '../../../shared/project.ts'
import { listProjects } from './api'
import { ProjectsContext, type ProjectsState } from './projectsContext'

const byName = (a: Project, b: Project) =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.key.localeCompare(b.key)

/** Loads the projects once, so the side nav and the pages share one list. */
export default function ProjectsProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setProjects(await listProjects())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load projects')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void reload()
  }, [reload])

  const upsertProject = useCallback((project: Project) => {
    setProjects((current) =>
      (current.some((p) => p.id === project.id)
        ? current.map((p) => (p.id === project.id ? project : p))
        : [...current, project]
      ).sort(byName),
    )
  }, [])

  const value = useMemo<ProjectsState>(
    () => ({ projects, loading, error, reload, upsertProject }),
    [projects, loading, error, reload, upsertProject],
  )
  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>
}
