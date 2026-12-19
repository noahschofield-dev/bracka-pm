// Helpers for the List page's web tests: a cell store with spy actions, and rows built the real way.
import { vi } from 'vitest'
import { computeRollups } from '../../shared/rollup.ts'
import type { Issue } from '../../shared/issue.ts'
import { EMPTY_LIST_QUERY } from '../features/list/listQuery'
import { buildListRows, siblingNeighbours, type ListIssueRow, type ListRow } from '../features/list/listRows'
import { createListStore, type ListCellActions, type ListCellState, type ListStore } from '../features/list/listStore'
import { ada, hierarchy, users, workflow } from './fixtures'

export function spyActions(): { [K in keyof ListCellActions]: ReturnType<typeof vi.fn> } & ListCellActions {
  return {
    updateIssue: vi.fn(async () => {}),
    toggleSelected: vi.fn(),
    toggleSelectAll: vi.fn(),
    startEdit: vi.fn(),
    stopEdit: vi.fn(),
    openQuickAdd: vi.fn(),
    setQuickAddText: vi.fn(),
    closeQuickAdd: vi.fn(),
    submitQuickAdd: vi.fn(async () => {}),
    moveStep: vi.fn(),
    openMoveTo: vi.fn(),
    promote: vi.fn(),
    openChangeType: vi.fn(),
    openMoveToProject: vi.fn(),
    addChild: vi.fn(),
    showError: vi.fn(),
  } as never
}

/** A store whose actions apply the simple store-only changes (edit, quick add text) like the page does. */
export function makeStore(issues: Issue[], overrides: Partial<ListCellState> = {}) {
  const actions = spyActions()
  const rows = buildListRows({
    projectId: 'p-brk', issues, hierarchies: [hierarchy], users, workflows: [workflow], rollups: computeRollups(issues), query: EMPTY_LIST_QUERY, currentUserId: ada.id,
    today: '2026-12-16', expandedIds: new Set(issues.map((i) => i.id)), pinnedIds: new Set(), addingUnder: new Set(),
  }).rows
  const store: ListStore = createListStore({
    issuesById: new Map(issues.map((i) => [i.id, i])),
    hierarchy,
    workflows: [workflow],
    users,
    labels: ['Backend', 'Frontend'],
    currentUser: ada,
    selectedIds: new Set(),
    selectAll: 'none',
    editing: null,
    savingCells: new Set(),
    quickAdd: null,
    sortActive: false,
    readOnly: false,
    moving: false,
    neighbours: siblingNeighbours(rows),
    actions,
    ...overrides,
  })
  // Real behaviour for the actions that only touch the store, so editors open and close.
  actions.startEdit.mockImplementation((rowId: string, column: never) => store.set({ editing: { rowId, column } }))
  actions.stopEdit.mockImplementation(() => store.set({ editing: null }))
  actions.openQuickAdd.mockImplementation((rowId: string) => store.set({ quickAdd: { rowId, text: '', saving: false }, editing: null }))
  actions.setQuickAddText.mockImplementation((text: string) => {
    const current = store.get().quickAdd
    if (current) store.set({ quickAdd: { ...current, text } })
  })
  actions.closeQuickAdd.mockImplementation(() => store.set({ quickAdd: null }))
  return { store, actions, rows }
}

export const issueRow = (rows: ListRow[], id: string): ListIssueRow => {
  const row = rows.find((r) => r.id === id)
  if (!row || row.kind !== 'issue') throw new Error(`No issue row ${id}`)
  return row
}
