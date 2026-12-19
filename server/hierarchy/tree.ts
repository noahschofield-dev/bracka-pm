// Stored tree positions (I19): every issue keeps its `depth` and its `path` (ancestor ids, root
// first, without itself), so tree queries read them instead of walking parent links. Writes that
// change a parent run these inside withHierarchyLock.
import { sql } from 'drizzle-orm'
import type { Tx } from './rules.ts'

/** Where an issue sits: the ids above it (root first) and how many there are. */
export interface TreePosition {
  path: string[]
  depth: number
}

/** The position of a child of `parent`, or of an issue without a parent when `parent` is null. */
export function positionUnder(parent: { id: string; path: string[] } | null): TreePosition {
  if (!parent) return { path: [], depth: 0 }
  const path = [...parent.path, parent.id]
  return { path, depth: path.length }
}

/** Whether two positions are the same place in the tree. */
export function samePosition(a: TreePosition, b: TreePosition): boolean {
  return a.depth === b.depth && a.path.length === b.path.length && a.path.every((id, index) => id === b.path[index])
}

/** A list of ids as one bound uuid[] parameter. */
export const uuidArray = (ids: string[]) => sql`${sql.param(ids)}::uuid[]`

/**
 * Locks the issue, all its descendants and its new parent, in id order (like the bulk edit, so the
 * two can't deadlock). Call it before any other row lock on those issues.
 */
export async function lockForReparent(tx: Tx, id: string, newParentId: string | null): Promise<void> {
  await tx.execute(sql`
    select id from issue
    where id = ${id}::uuid
       or path @> array[${id}::uuid]
       ${newParentId ? sql`or id = ${newParentId}::uuid` : sql``}
    order by id
    for update
  `)
}

/**
 * After the issue `id` moved from position `from` to `to`, rewrites every descendant's path and depth
 * in one statement. updated_at is left alone: moving a subtree isn't an edit of its issues.
 */
export async function rebaseDescendants(tx: Tx, id: string, from: TreePosition, to: TreePosition): Promise<void> {
  await tx.execute(sql`
    update issue
    set path = ${uuidArray(to.path)} || path[(${from.depth}::int + 1):],
        depth = depth + ${to.depth - from.depth}::int
    where path @> array[${id}::uuid]
  `)
}
