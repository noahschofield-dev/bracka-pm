import { useMatch } from 'react-router'
import type { Project } from '../../../shared/project.ts'
import { useSession } from '../../lib/auth-client'
import { findProjectByKey, pickDefaultProject } from './projectLookup'
import { readLastProjectId } from './projectPrefs'
import { useProjects } from './projectsContext'

/**
 * The project the side nav points at: the one in the URL, else the last-used active one,
 * else the first active one, else null.
 */
export function useNavProject(): Project | null {
  const { projects } = useProjects()
  const { data: session } = useSession()
  const match = useMatch({ path: '/p/:projectKey', end: false })
  const fromUrl = match?.params.projectKey ? findProjectByKey(projects, match.params.projectKey) : undefined
  if (fromUrl) return fromUrl
  const userId = session?.user?.id
  return pickDefaultProject(projects, userId ? readLastProjectId(userId) : null)
}
