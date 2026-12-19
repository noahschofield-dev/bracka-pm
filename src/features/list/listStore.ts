// A tiny external store for the state the cell components share.
//
// Syncfusion renders column templates itself, so they can't be relied on to see React context or
// to re-render when ListPage's state changes. The templates are created once and capture this
// store instead; each cell subscribes to just the part it needs (useSyncExternalStore).
import { useSyncExternalStore } from 'react'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import type { Issue, IssueUpdate } from '../../../shared/issue.ts'
import type { UserSummary } from '../../../shared/user.ts'
import type { Workflow } from '../../../shared/workflow.ts'
import type { ListColumnId } from './listColumns'

export interface ListCellActions {
  /** Never throws: errors go to the page's alert. */
  updateIssue(id: string, changes: IssueUpdate, column: ListColumnId): Promise<void>
  toggleSelected(id: string): void
  toggleSelectAll(): void
  startEdit(rowId: string, column: ListColumnId): void
  stopEdit(): void
  openQuickAdd(rowId: string): void
  setQuickAddText(text: string): void
  closeQuickAdd(): void
  submitQuickAdd(): Promise<void>
  moveStep(id: string, direction: 'up' | 'down'): void
  /** "Make subtask of…": opens the dialog. */
  openMoveTo(id: string): void
  /** Promotes the issue one level: at once when its type fits, otherwise through the dialog. */
  promote(id: string): void
  openChangeType(id: string): void
  openMoveToProject(id: string): void
  addChild(parentId: string): void
  showError(message: string): void
}

export interface ListCellState {
  issuesById: Map<string, Issue>
  hierarchy: Hierarchy | null
  /** Every workflow, or null while loading or when they couldn't be loaded. */
  workflows: Workflow[] | null
  /** The workflows are still loading (null with no error), so missing statuses aren't a failure yet. */
  workflowsLoading?: boolean
  users: UserSummary[] | null
  labels: string[]
  currentUser: UserSummary | null
  selectedIds: ReadonlySet<string>
  selectAll: 'none' | 'some' | 'all'
  editing: { rowId: string; column: ListColumnId } | null
  /** '<rowId>:<column>' for each cell with a save in flight. */
  savingCells: ReadonlySet<string>
  quickAdd: { rowId: string; text: string; saving: boolean } | null
  sortActive: boolean
  /** The project is archived: cells, checkboxes and the row menu are disabled. */
  readOnly: boolean
  /** A move request is in flight. */
  moving: boolean
  neighbours: Map<string, { previousId: string | null; nextId: string | null }>
  actions: ListCellActions
}

export interface ListStore {
  get(): ListCellState
  set(patch: Partial<ListCellState>): void
  subscribe(listener: () => void): () => void
}

export function createListStore(initial: ListCellState): ListStore {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    set(patch) {
      // Only notify when something actually changed, so cells don't re-render for nothing.
      const keys = Object.keys(patch) as (keyof ListCellState)[]
      if (keys.every((key) => Object.is(state[key], patch[key]))) return
      state = { ...state, ...patch }
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/**
 * Reads part of the store. The selector must return a primitive or an existing reference (never a
 * fresh object), or the component re-renders in a loop.
 */
export function useListStore<T>(store: ListStore, selector: (state: ListCellState) => T): T {
  const read = () => selector(store.get())
  return useSyncExternalStore(store.subscribe, read, read)
}
