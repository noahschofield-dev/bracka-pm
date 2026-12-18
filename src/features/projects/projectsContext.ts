import { createContext, useContext } from 'react'
import type { Project } from '../../../shared/project.ts'

export interface ProjectsState {
  /** Every project, archived ones included, ordered by name. */
  projects: Project[]
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  /** Swaps in the server's copy of a project (or adds it). */
  upsertProject: (project: Project) => void
}

export const ProjectsContext = createContext<ProjectsState | null>(null)

export function useProjects(): ProjectsState {
  const value = useContext(ProjectsContext)
  if (!value) throw new Error('useProjects must be used inside a ProjectsProvider')
  return value
}

/** The project from the URL (/p/:projectKey). Provided by ProjectRoute. */
export const CurrentProjectContext = createContext<Project | null>(null)

export function useCurrentProject(): Project {
  const value = useContext(CurrentProjectContext)
  if (!value) throw new Error('useCurrentProject must be used inside a ProjectRoute')
  return value
}
