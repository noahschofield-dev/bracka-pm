// Where an issue sits in one project's list: its order and its section there.
import { placementIn, type Issue } from '../../../shared/issue.ts'

/** The issue's rank in `projectId`: its own in its home project, the extra placement's in another. */
export function rankIn(issue: Issue, projectId: string): string {
  return placementIn(issue, projectId)?.rank ?? issue.rank
}

/**
 * Each issue's section in `projectId`, taken from its root item (a sub-item sits in its root item's
 * section). Issues whose chain can't be followed to a root item in the list map to null.
 * One pass with memoizing, safe against parent cycles in bad data.
 */
export function sectionIdsByIssue(issues: Issue[], projectId: string): Map<string, string | null> {
  const byId = new Map(issues.map((issue) => [issue.id, issue]))
  const result = new Map<string, string | null>()
  for (const start of issues) {
    if (result.has(start.id)) continue
    const path: Issue[] = []
    const seen = new Set<string>()
    let current: Issue | undefined = start
    let section: string | null = null
    while (current) {
      const known = result.get(current.id)
      if (known !== undefined) {
        section = known
        break
      }
      if (seen.has(current.id)) break
      seen.add(current.id)
      path.push(current)
      if (current.parentId === null) {
        section = placementIn(current, projectId)?.sectionId ?? null
        break
      }
      current = byId.get(current.parentId)
    }
    for (const issue of path) result.set(issue.id, section)
  }
  return result
}
