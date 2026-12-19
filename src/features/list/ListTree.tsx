// The only file that imports the Syncfusion TreeGrid. It stays thin: all the decisions (which rows,
// what a drop means, what a cell shows) live in pure modules and plain React cells, which are
// tested. Web tests replace this file with src/test/fakeListTree.tsx; it is checked by hand.
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import {
  ColumnDirective,
  ColumnsDirective,
  Inject,
  Reorder,
  Resize,
  RowDD,
  TreeGridComponent,
  VirtualScroll,
  type RowCollapsedEventArgs,
  type RowDragEventArgs,
  type RowExpandedEventArgs,
} from '@syncfusion/ej2-react-treegrid'
import '@syncfusion/ej2-material3-theme/styles/treegrid/index.css'
import AssigneeCell from './cells/AssigneeCell'
import DateCell from './cells/DateCell'
import EstimateCell from './cells/EstimateCell'
import LabelsCell from './cells/LabelsCell'
import PriorityCell from './cells/PriorityCell'
import { KeyCell, ProgressCell, TimestampCell, TypeCell } from './cells/ReadOnlyCells'
import RowActionsMenu from './cells/RowActionsMenu'
import { SelectAllHeader, SelectCell } from './cells/SelectCell'
import StatusCell from './cells/StatusCell'
import SummaryCell from './cells/SummaryCell'
import type { DropPosition } from './listDrop'
import { LIST_COLUMNS, LIST_COLUMN_IDS, visibleColumnIds, type ListColumnId, type ListColumnState } from './listColumns'
import { rowsChanged, type ListRow } from './listRows'
import type { ListStore } from './listStore'
import './cells/cells.scss'
import './ListTree.scss'

export interface ListTreeHandle {
  expandAll(): void
  collapseAll(): void
  /** Focuses a row's Actions button once the row has rendered. */
  focusRowAction(id: string): void
}

export interface ListTreeProps {
  rows: ListRow[]
  columns: ListColumnState
  store: ListStore
  sortActive: boolean
  onExpandedChange: (id: string, expanded: boolean) => void
  onDrop: (draggedId: string, target: ListRow, position: DropPosition) => void
  /** True when dropping here would be allowed. */
  onDragCheck: (draggedId: string, target: ListRow, position: DropPosition) => boolean
  /** The new order of the visible data columns after a header drag. */
  onColumnOrderChange: (order: ListColumnId[]) => void
  onColumnResize: (id: ListColumnId, width: number) => void
  ref?: Ref<ListTreeHandle>
}

const ROW_HEIGHT = 40
const SELECT_WIDTH = 44
const ACTIONS_WIDTH = 52

type Template = (row: ListRow) => ReactNode

/**
 * One template per column. They're created once per store and capture it, so they never depend on React context.
 *
 * Every template, including the select and actions ones, must keep the same identity between renders.
 * When one changes, the Syncfusion wrapper removes the cells of every column and doesn't put them back.
 */
function buildTemplates(store: ListStore): Record<ListColumnId | 'select' | 'actions', Template> & { selectHeader: () => ReactNode } {
  return {
    selectHeader: () => <SelectAllHeader store={store} />,
    select: (row) => <SelectCell row={row} store={store} />,
    actions: (row) => <RowActionsMenu row={row} store={store} />,
    key: (row) => <KeyCell row={row} store={store} />,
    type: (row) => <TypeCell row={row} store={store} />,
    summary: (row) => <SummaryCell row={row} store={store} />,
    status: (row) => <StatusCell row={row} store={store} />,
    assignee: (row) => <AssigneeCell row={row} store={store} />,
    priority: (row) => <PriorityCell row={row} store={store} />,
    startDate: (row) => <DateCell row={row} store={store} column="startDate" />,
    dueDate: (row) => <DateCell row={row} store={store} column="dueDate" />,
    estimate: (row) => <EstimateCell row={row} store={store} />,
    progress: (row) => <ProgressCell row={row} store={store} />,
    labels: (row) => <LabelsCell row={row} store={store} />,
    createdAt: (row) => <TimestampCell row={row} store={store} column="createdAt" />,
    updatedAt: (row) => <TimestampCell row={row} store={store} column="updatedAt" />,
  }
}

/** The TreeGrid edits the records it's given (it adds parent and child links), so it gets copies. */
const cloneRows = (rows: ListRow[]) => rows.map((row) => ({ ...row }))

const isColumnId = (value: unknown): value is ListColumnId =>
  typeof value === 'string' && (LIST_COLUMN_IDS as readonly string[]).includes(value)

/** 'topSegment' and the others from the TreeGrid, or worked out from the pointer when it says 'Invalid'. */
function dropPositionOf(args: RowDragEventArgs, tr: Element): DropPosition | null {
  switch (args.dropPosition) {
    case 'topSegment':
      return 'above'
    case 'middleSegment':
      return 'child'
    case 'bottomSegment':
      return 'below'
  }
  const original = (args.originalEvent as { event?: MouseEvent | TouchEvent } | undefined)?.event
  const y = original
    ? 'changedTouches' in original
      ? original.changedTouches[0]?.clientY
      : original.clientY
    : undefined
  if (y === undefined) return null
  const rect = tr.getBoundingClientRect()
  if (rect.height === 0) return null
  const ratio = (y - rect.top) / rect.height
  return ratio < 1 / 3 ? 'above' : ratio < 2 / 3 ? 'child' : 'below'
}

export default function ListTree({ ref, ...props }: ListTreeProps) {
  const { columns } = props
  const innerRef = useRef<Pick<ListTreeHandle, 'expandAll' | 'collapseAll'>>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(480)

  // The page gives the tree whatever room is left. Virtualization needs the height in pixels.
  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const measure = () => {
      const next = Math.floor(wrapper.clientHeight)
      if (next > 0) setHeight(next)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(wrapper)
    return () => observer.disconnect()
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      expandAll: () => innerRef.current?.expandAll(),
      collapseAll: () => innerRef.current?.collapseAll(),
      focusRowAction(id) {
        requestAnimationFrame(() => {
          wrapperRef.current?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"].list-cell__actions`)?.focus()
        })
      },
    }),
    [],
  )

  // Keys are handled in the capture phase, before the grid's own listeners see them.
  function onKeyDownCapture(e: KeyboardEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement
    if (target.closest('.list-cell__editor, [role="menu"]')) return
    const td = target.closest<HTMLElement>('td')
    if (!td) return

    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      // Only on the Summary cell, where the expander is.
      if (target === td && td.querySelector('.e-treecolumn-container') && toggleFromKey(wrapperRef.current, td, e.key === 'ArrowRight')) {
        e.preventDefault()
        e.stopPropagation()
      }
      return
    }

    if (e.key === 'Enter' || e.key === 'F2') {
      const activate = td.querySelector<HTMLElement>('[data-cell-activate]')
      if (!activate) return
      // A focused button already activates itself on Enter.
      if (e.key === 'Enter' && activate.tagName === 'BUTTON' && activate.contains(target)) return
      e.preventDefault()
      e.stopPropagation()
      activate.click()
      return
    }

    if (e.key === ' ' && target === td) {
      const checkbox = td.querySelector<HTMLInputElement>('input.list-cell__select')
      if (checkbox) {
        e.preventDefault()
        e.stopPropagation()
        checkbox.click()
      }
    }
  }

  return (
    <div ref={wrapperRef} className="list-tree" onKeyDownCapture={onKeyDownCapture}>
      {/* A new key remounts the grid, which is how a changed column order or visibility is applied. */}
      <ListGrid key={visibleColumnIds(columns).join(',')} ref={innerRef} {...props} height={height} wrapper={wrapperRef} />
    </div>
  )
}

/** Expands or collapses the row of a tree-column cell. Returns true when it did something. */
function toggleFromKey(wrapper: HTMLElement | null, td: HTMLElement, expand: boolean): boolean {
  const tr = td.closest('tr')
  const grid = (wrapper?.querySelector('.e-treegrid') as (HTMLElement & { ej2_instances?: TreeGridComponent[] }) | null)
    ?.ej2_instances?.[0]
  if (!tr || !grid) return false
  const record = grid.getRowInfo(tr).rowData as { kind?: string; expanded?: boolean; hasChildRecords?: boolean } | undefined
  if (!record || record.kind !== 'issue' || !record.hasChildRecords) return false
  if (expand && !record.expanded) {
    grid.expandRow(tr as HTMLTableRowElement)
    return true
  }
  if (!expand && record.expanded) {
    grid.collapseRow(tr as HTMLTableRowElement)
    return true
  }
  return false
}

interface ListGridProps extends Omit<ListTreeProps, 'ref'> {
  height: number
  wrapper: RefObject<HTMLDivElement | null>
  ref?: Ref<Pick<ListTreeHandle, 'expandAll' | 'collapseAll'>>
}

function ListGrid({
  ref,
  rows,
  columns,
  store,
  sortActive,
  height,
  wrapper,
  onExpandedChange,
  onDrop,
  onDragCheck,
  onColumnOrderChange,
  onColumnResize,
}: ListGridProps) {
  const gridRef = useRef<TreeGridComponent>(null)
  // The grid's rows at mount. After that they're replaced on the grid itself (see the effect below).
  const [initialData] = useState(() => cloneRows(rows))
  const shownRows = useRef(rows)
  // What the grid itself believes about each parent's expansion.
  const gridExpanded = useRef(new Map(rows.map((row) => [row.id, row.expanded])))
  const templates = useMemo(() => buildTemplates(store), [store])
  const visible = visibleColumnIds(columns)

  useImperativeHandle(
    ref,
    () => ({
      expandAll: () => gridRef.current?.expandAll(),
      collapseAll: () => gridRef.current?.collapseAll(),
    }),
    [],
  )

  // New rows: a changed shape (rows added, removed, moved) rebuilds the tree. Anything else (a status
  // edit, a new label) is written into the rows in place, so scroll position and expansion stay.
  useEffect(() => {
    const previous = shownRows.current
    if (previous === rows) return
    shownRows.current = rows
    const grid = gridRef.current
    const diff = rowsChanged(previous, rows)
    // Expansion changed by something other than the grid (Expand all, Add child): rebuild from the data.
    const expansionChanged = diff.changed.some((row) => row.expanded !== (gridExpanded.current.get(row.id) ?? row.expanded))
    if (!grid) return
    const rebuild = () => {
      gridExpanded.current = new Map(rows.map((row) => [row.id, row.expanded]))
      grid.dataSource = cloneRows(rows)
    }
    if (diff.structural || expansionChanged) {
      rebuild()
      return
    }
    try {
      for (const row of diff.changed) grid.setRowData(row.id, { ...row })
    } catch {
      rebuild()
    }
  }, [rows])

  // The select column is index 0. The hidden id column is declared last, so it never shifts this.
  const treeColumnIndex = 1 + Math.max(visible.indexOf('summary'), 0)

  function rowOf(element: Element | null | undefined): ListRow | null {
    const tr = element?.closest('tr')
    if (!tr || !gridRef.current) return null
    const record = gridRef.current.getRowInfo(tr).rowData as ListRow | undefined
    return record && (record.kind === 'issue' || record.kind === 'add') ? record : null
  }

  function onRowDragStart(args: RowDragEventArgs) {
    const dragged = args.data?.[0] as ListRow | undefined
    if (!dragged || dragged.kind !== 'issue' || store.get().moving) args.cancel = true
  }

  function onRowDrag(args: RowDragEventArgs) {
    const dragged = args.data?.[0] as ListRow | undefined
    const target = rowOf(args.target)
    const tr = args.target?.closest('tr')
    let invalid = false
    if (dragged && target && tr && target.id !== dragged.id) {
      const position = dropPositionOf(args, tr)
      invalid = position !== null && !onDragCheck(dragged.id, target, position)
    }
    wrapper.current?.classList.toggle('is-drop-invalid', invalid)
  }

  function onRowDrop(args: RowDragEventArgs) {
    // We move through the API and re-render from state, so the grid never reorders its own data.
    args.cancel = true
    wrapper.current?.classList.remove('is-drop-invalid')
    const dragged = args.data?.[0] as ListRow | undefined
    const target = rowOf(args.target)
    const tr = args.target?.closest('tr')
    if (!dragged || dragged.kind !== 'issue' || !target || !tr) return
    const position = dropPositionOf(args, tr)
    if (position) onDrop(dragged.id, target, position)
  }

  function onActionComplete(args: { requestType?: string }) {
    if (args.requestType !== 'reorder') return
    const order = (gridRef.current?.getColumns(true) ?? [])
      .map((column) => column.field)
      .filter(isColumnId)
    if (order.length > 0) onColumnOrderChange(order)
  }

  return (
    <TreeGridComponent
      ref={gridRef}
      id="issue-list"
      dataSource={initialData}
      idMapping="id"
      parentIdMapping="treeParentId"
      expandStateMapping="expanded"
      treeColumnIndex={treeColumnIndex}
      height={height}
      rowHeight={ROW_HEIGHT}
      enableVirtualization
      selectionSettings={{ type: 'Single', mode: 'Row' }}
      allowRowDragAndDrop={!sortActive}
      allowResizing
      allowReordering
      allowSorting={false}
      allowFiltering={false}
      expanded={(args: RowExpandedEventArgs) => {
        const record = args.data as ListRow | undefined
        if (record?.kind !== 'issue') return
        gridExpanded.current.set(record.id, true)
        onExpandedChange(record.id, true)
      }}
      collapsed={(args: RowCollapsedEventArgs) => {
        const record = args.data as ListRow | undefined
        if (record?.kind !== 'issue') return
        gridExpanded.current.set(record.id, false)
        onExpandedChange(record.id, false)
      }}
      rowDataBound={(args) => {
        const record = args.data as ListRow | undefined
        if (!record) return
        args.row?.classList.toggle('is-add-row', record.kind === 'add')
        args.row?.classList.toggle('is-context-row', record.kind === 'issue' && record.isContext)
      }}
      rowDragStart={onRowDragStart}
      rowDrag={onRowDrag}
      rowDrop={onRowDrop}
      resizeStop={(args) => {
        const id = args.column?.field
        const width = parseFloat(String(args.column?.width))
        if (isColumnId(id) && Number.isFinite(width)) onColumnResize(id, width)
      }}
      actionComplete={onActionComplete}
    >
      <ColumnsDirective>
        <ColumnDirective
          field="select"
          headerText="Select"
          width={SELECT_WIDTH}
          minWidth={SELECT_WIDTH}
          allowReordering={false}
          allowResizing={false}
          headerTemplate={templates.selectHeader}
          template={templates.select}
        />
        {visible.map((id) => (
          <ColumnDirective
            key={id}
            field={id}
            headerText={LIST_COLUMNS[id].header}
            width={columns.widths[id] ?? LIST_COLUMNS[id].width}
            minWidth={LIST_COLUMNS[id].minWidth}
            template={templates[id]}
          />
        ))}
        <ColumnDirective
          field="actions"
          headerText="Actions"
          width={ACTIONS_WIDTH}
          minWidth={ACTIONS_WIDTH}
          allowReordering={false}
          allowResizing={false}
          template={templates.actions}
        />
        {/* The primary key the drag and drop needs. Last, so it never shifts the tree column's index. */}
        <ColumnDirective field="id" isPrimaryKey visible={false} />
      </ColumnsDirective>
      <Inject services={[VirtualScroll, RowDD, Resize, Reorder]} />
    </TreeGridComponent>
  )
}
