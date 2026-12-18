// Test controls for src/test/fakeListTree.tsx: drive drops, and read the props the page passed to the tree.
import type { DropPosition } from '../features/list/listDrop'
import type { ListTreeProps } from '../features/list/ListTree'

/** The props of the most recent render. */
let latest: ListTreeProps | null = null
export const setLatestTreeProps = (props: ListTreeProps) => {
  latest = props
}
export const fakeTree = {
  props: () => latest!,
  /** Calls `onDrop` the way the grid's rowDrop does. */
  drop(draggedId: string, targetId: string, position: DropPosition) {
    const target = latest!.rows.find((r) => r.id === targetId)
    if (!target) throw new Error(`No row ${targetId}`)
    latest!.onDrop(draggedId, target, position)
  },
  /** What `onDragCheck` says about a drop here (true = allowed). */
  dragCheck(draggedId: string, targetId: string, position: DropPosition): boolean {
    const target = latest!.rows.find((r) => r.id === targetId)
    if (!target) throw new Error(`No row ${targetId}`)
    return latest!.onDragCheck(draggedId, target, position)
  },
  expandAllCalls: 0,
  collapseAllCalls: 0,
  reset() {
    latest = null
    fakeTree.expandAllCalls = 0
    fakeTree.collapseAllCalls = 0
  },
}

