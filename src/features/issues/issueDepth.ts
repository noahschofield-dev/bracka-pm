// How deep issues sit in the tree, for the max depth rule and the depth labels. Pure and linear.
// Both functions are safe against parent cycles in bad data.
import type { Issue } from '../../../shared/issue.ts'

/** Each issue's depth: 0 for an issue without a loaded parent, 1 for its children, and so on. */
export function issueDepths(issues: Issue[]): Map<string, number> {
  const byId = new Map(issues.map((issue) => [issue.id, issue]))
  const depths = new Map<string, number>()
  for (const issue of issues) {
    if (depths.has(issue.id)) continue
    // Walk up until a known depth, the top, or a repeat (a cycle), then number the chain top down.
    const chain: Issue[] = []
    const onChain = new Set<string>()
    let base = 0
    let current: Issue | undefined = issue
    while (current) {
      const known = depths.get(current.id)
      if (known !== undefined) {
        base = known + 1
        break
      }
      if (onChain.has(current.id)) break
      chain.push(current)
      onChain.add(current.id)
      current = current.parentId ? byId.get(current.parentId) : undefined
    }
    for (let i = chain.length - 1; i >= 0; i--) depths.set(chain[i].id, base + (chain.length - 1 - i))
  }
  return depths
}

/** The issue and its descendants, and how many item levels they span (1 for an issue without children). */
export function subtreeOf(issues: Issue[], id: string): { ids: Set<string>; levels: number } {
  const children = new Map<string, Issue[]>()
  for (const issue of issues) {
    if (issue.parentId === null) continue
    const list = children.get(issue.parentId)
    if (list) list.push(issue)
    else children.set(issue.parentId, [issue])
  }
  const ids = new Set<string>([id])
  let levels = 1
  let frontier = [id]
  while (frontier.length > 0) {
    const next: string[] = []
    for (const parentId of frontier) {
      for (const child of children.get(parentId) ?? []) {
        if (ids.has(child.id)) continue
        ids.add(child.id)
        next.push(child.id)
      }
    }
    if (next.length > 0) levels += 1
    frontier = next
  }
  return { ids, levels }
}
