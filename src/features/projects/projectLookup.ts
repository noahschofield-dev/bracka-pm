import type { Project } from '../../../shared/project.ts'

/** The project whose current or retired key is `key` (any letter case), or undefined. */
export function findProjectByKey(projects: Project[], key: string): Project | undefined {
  const wanted = key.toUpperCase()
  return (
    projects.find((p) => p.key === wanted) ?? projects.find((p) => p.previousKeys.includes(wanted))
  )
}

/** The project to open when no project is named: the last-used active one, else the first active one. */
export function pickDefaultProject(projects: Project[], lastId: string | null): Project | null {
  const active = projects.filter((p) => p.archivedAt === null)
  return active.find((p) => p.id === lastId) ?? active[0] ?? null
}

/** The page after /p/<key>/, e.g. 'board' or 'list', or null. */
export function projectPageOf(pathname: string): 'board' | 'list' | null {
  const match = /^\/p\/[^/]+\/(board|list)(?:\/|$)/.exec(pathname)
  return match ? (match[1] as 'board' | 'list') : null
}
