// Client-side twin of the server's getRollups (server/hierarchy/queries.ts): the same rule,
// computed from issues already loaded, so the UI updates the moment something changes.
import type { Issue, IssueRollup } from './issue.ts'

type RollupInput = Pick<Issue, 'id' | 'parentId' | 'statusCategory' | 'estimate'>

/**
 * Done (any status in the Done category), total and estimate sum over all descendants (every depth, excluding the issue itself).
 * Issues without descendants are absent. `estimate` is null when no descendant has one.
 */
export function computeRollups(issues: RollupInput[]): Map<string, IssueRollup> {
  const byParent = new Map<string, RollupInput[]>()
  for (const issue of issues) {
    if (issue.parentId === null) continue
    const list = byParent.get(issue.parentId)
    if (list) list.push(issue)
    else byParent.set(issue.parentId, [issue])
  }

  const result = new Map<string, IssueRollup>()
  for (const issue of issues) {
    if (!byParent.has(issue.id)) continue
    let done = 0
    let total = 0
    let estimate: number | null = null
    const seen = new Set<string>([issue.id])
    const stack = [...(byParent.get(issue.id) ?? [])]
    while (stack.length > 0) {
      const next = stack.pop()!
      if (seen.has(next.id)) continue
      seen.add(next.id)
      total++
      if (next.statusCategory === 'done') done++
      if (next.estimate !== null) estimate = (estimate ?? 0) + next.estimate
      stack.push(...(byParent.get(next.id) ?? []))
    }
    result.set(issue.id, { done, total, estimate })
  }
  return result
}
