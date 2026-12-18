// The List page's columns: what exists, the defaults, and the saved layout.

export const LIST_COLUMN_IDS = [
  'key',
  'type',
  'summary',
  'status',
  'assignee',
  'priority',
  'startDate',
  'dueDate',
  'estimate',
  'progress',
  'labels',
  'createdAt',
  'updatedAt',
] as const
export type ListColumnId = (typeof LIST_COLUMN_IDS)[number]
/** Labels can't be sorted (an issue has several). */
export type ListSortKey = Exclude<ListColumnId, 'labels'>
export const LIST_SORT_KEYS: readonly ListSortKey[] = LIST_COLUMN_IDS.filter(
  (id): id is ListSortKey => id !== 'labels',
)

export interface ListColumnDef {
  id: ListColumnId
  header: string
  width: number
  minWidth: number
  defaultVisible: boolean
  hideable: boolean
  editable: boolean
}

const WIDTH_MAX = 800

const def = (
  id: ListColumnId,
  header: string,
  width: number,
  minWidth: number,
  options: { defaultVisible?: boolean; hideable?: boolean; editable?: boolean } = {},
): ListColumnDef => ({
  id,
  header,
  width,
  minWidth,
  defaultVisible: options.defaultVisible ?? true,
  hideable: options.hideable ?? true,
  editable: options.editable ?? false,
})

export const LIST_COLUMNS: Record<ListColumnId, ListColumnDef> = {
  key: def('key', 'Key', 96, 80),
  type: def('type', 'Type', 130, 90),
  summary: def('summary', 'Summary', 360, 200, { hideable: false, editable: true }),
  status: def('status', 'Status', 140, 110, { editable: true }),
  assignee: def('assignee', 'Assignee', 180, 120, { editable: true }),
  priority: def('priority', 'Priority', 130, 100, { editable: true }),
  startDate: def('startDate', 'Start', 130, 110, { editable: true }),
  dueDate: def('dueDate', 'Due', 130, 110, { editable: true }),
  estimate: def('estimate', 'Estimate', 110, 90, { editable: true }),
  progress: def('progress', 'Progress', 140, 110),
  labels: def('labels', 'Labels', 200, 120, { defaultVisible: false, editable: true }),
  createdAt: def('createdAt', 'Created', 130, 100, { defaultVisible: false }),
  updatedAt: def('updatedAt', 'Updated', 130, 100, { defaultVisible: false }),
}

export interface ListColumnState {
  /** Every column id, in display order (hidden ones keep their place). */
  order: ListColumnId[]
  hidden: ListColumnId[]
  widths: Partial<Record<ListColumnId, number>>
}

export const DEFAULT_COLUMN_STATE: ListColumnState = {
  order: [...LIST_COLUMN_IDS],
  hidden: LIST_COLUMN_IDS.filter((id) => !LIST_COLUMNS[id].defaultVisible),
  widths: {},
}

const isColumnId = (value: unknown): value is ListColumnId =>
  typeof value === 'string' && (LIST_COLUMN_IDS as readonly string[]).includes(value)

const clampWidth = (id: ListColumnId, width: number) =>
  Math.min(WIDTH_MAX, Math.max(LIST_COLUMNS[id].minWidth, Math.round(width)))

/** Makes any stored value safe to use: unknown ids dropped, missing ones added, widths clamped. */
export function normalizeColumnState(raw: unknown): ListColumnState {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_COLUMN_STATE, order: [...DEFAULT_COLUMN_STATE.order], hidden: [...DEFAULT_COLUMN_STATE.hidden] }
  }
  const input = raw as Record<string, unknown>
  const order: ListColumnId[] = []
  const seen = new Set<ListColumnId>()
  if (Array.isArray(input.order)) {
    for (const id of input.order) {
      if (isColumnId(id) && !seen.has(id)) {
        seen.add(id)
        order.push(id)
      }
    }
  }
  // Columns the stored layout doesn't know about (added later) keep their default place and visibility.
  const missing = LIST_COLUMN_IDS.filter((id) => !seen.has(id))
  order.push(...missing)

  const hidden = new Set<ListColumnId>()
  if (Array.isArray(input.hidden)) {
    for (const id of input.hidden) if (isColumnId(id) && LIST_COLUMNS[id].hideable) hidden.add(id)
  }
  for (const id of missing) if (!LIST_COLUMNS[id].defaultVisible) hidden.add(id)

  const widths: Partial<Record<ListColumnId, number>> = {}
  if (typeof input.widths === 'object' && input.widths !== null && !Array.isArray(input.widths)) {
    for (const [id, width] of Object.entries(input.widths)) {
      if (isColumnId(id) && typeof width === 'number' && Number.isFinite(width)) widths[id] = clampWidth(id, width)
    }
  }
  return { order, hidden: [...hidden], widths }
}

export function visibleColumnIds(state: ListColumnState): ListColumnId[] {
  const hidden = new Set(state.hidden)
  return state.order.filter((id) => !hidden.has(id))
}

/** Swaps a column with its visible neighbour. Unchanged at either end. */
export function moveColumn(state: ListColumnState, id: ListColumnId, delta: -1 | 1): ListColumnState {
  const hidden = new Set(state.hidden)
  const index = state.order.indexOf(id)
  if (index < 0) return state
  let other = index + delta
  while (other >= 0 && other < state.order.length && hidden.has(state.order[other])) other += delta
  if (other < 0 || other >= state.order.length) return state
  const order = [...state.order]
  ;[order[index], order[other]] = [order[other], order[index]]
  return { ...state, order }
}

export function setColumnVisible(state: ListColumnState, id: ListColumnId, visible: boolean): ListColumnState {
  if (!LIST_COLUMNS[id].hideable) return state
  const hidden = state.hidden.filter((h) => h !== id)
  if (!visible) hidden.push(id)
  return { ...state, hidden }
}

/**
 * Applies a new order of the *visible* columns (from a header drag), keeping hidden columns
 * where they were relative to the others. Unknown ids are ignored.
 */
export function setColumnOrder(state: ListColumnState, order: ListColumnId[]): ListColumnState {
  const hidden = new Set(state.hidden)
  const wanted = order.filter((id, i) => isColumnId(id) && !hidden.has(id) && order.indexOf(id) === i)
  const queue = [...wanted]
  const next = state.order.map((id) => (hidden.has(id) ? id : (queue.shift() ?? id)))
  // Visible columns missing from `order` (shouldn't happen) keep their old slot.
  return normalizeColumnState({ ...state, order: next })
}

export function setColumnWidth(state: ListColumnState, id: ListColumnId, width: number): ListColumnState {
  if (!Number.isFinite(width)) return state
  return { ...state, widths: { ...state.widths, [id]: clampWidth(id, width) } }
}
