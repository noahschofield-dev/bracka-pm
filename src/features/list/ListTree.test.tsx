// jsdom can't run the Syncfusion TreeGrid, so this replaces it with a stand-in that records the
// templates it's given. It covers the one rule the real grid depends on: templates never change.
import { act, render } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeIssue } from '../../test/fixtures'
import { makeStore } from '../../test/listHelpers'
import { DEFAULT_COLUMN_STATE, setColumnWidth } from './listColumns'
import ListTree, { type ListTreeProps } from './ListTree'

const { renders } = vi.hoisted(() => ({ renders: [] as Record<string, unknown>[] }))

vi.mock('@syncfusion/ej2-material3-theme/styles/treegrid/index.css', () => ({}))
vi.mock('@syncfusion/ej2-react-treegrid', async () => {
  const { Children } = await import('react')
  type Column = ReactElement<{ field: string; template?: unknown; headerTemplate?: unknown }>
  const ColumnsDirective = () => null
  return {
    ColumnsDirective,
    ColumnDirective: () => null,
    Inject: () => null,
    Reorder: {},
    Resize: {},
    RowDD: {},
    VirtualScroll: {},
    TreeGridComponent: ({ children }: { children: ReactNode }) => {
      const directive = Children.toArray(children).find((child) => (child as ReactElement).type === ColumnsDirective)
      const templates: Record<string, unknown> = {}
      for (const column of Children.toArray((directive as ReactElement<{ children: ReactNode }>).props.children) as Column[]) {
        templates[column.props.field] = column.props.template
        templates[`${column.props.field}:header`] = column.props.headerTemplate
      }
      renders.push(templates)
      return null
    },
  }
})

function setUp() {
  const { store, rows } = makeStore([makeIssue({ id: 'a' }), makeIssue({ id: 'b' })])
  const props: ListTreeProps = {
    rows,
    columns: DEFAULT_COLUMN_STATE,
    store,
    sortActive: false,
    onExpandedChange: vi.fn(),
    onDrop: vi.fn(),
    onDragCheck: () => true,
    onColumnOrderChange: vi.fn(),
    onColumnResize: vi.fn(),
  }
  return { props, ...render(<ListTree {...props} />) }
}

const expectSameTemplates = () => {
  expect(renders.length).toBeGreaterThan(1)
  const [first, ...rest] = renders
  expect(first).toMatchObject({
    select: expect.any(Function),
    'select:header': expect.any(Function),
    summary: expect.any(Function),
    actions: expect.any(Function),
  })
  for (const templates of rest) {
    for (const name of Object.keys(first)) expect(templates[name], name).toBe(first[name])
  }
}

// A template that changes makes the Syncfusion wrapper remove the cells of every column.
describe('ListTree templates', () => {
  beforeEach(() => {
    renders.length = 0
  })

  it('stay the same when a saved edit, a sort or a column width re-renders the grid', () => {
    const { props, rerender } = setUp()
    rerender(<ListTree {...props} sortActive />)
    rerender(<ListTree {...props} columns={setColumnWidth(DEFAULT_COLUMN_STATE, 'summary', 400)} />)
    rerender(<ListTree {...props} rows={[...props.rows]} onDrop={vi.fn()} />)
    expectSameTemplates()
  })

  it('stay the same when the height changes', () => {
    let resized = () => {}
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback
        }
        observe() {}
        disconnect() {}
      },
    )
    const clientHeight = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300)
    try {
      setUp()
      const before = renders.length
      clientHeight.mockReturnValue(700)
      act(() => resized())
      expect(renders.length).toBeGreaterThan(before)
      expectSameTemplates()
    } finally {
      clientHeight.mockRestore()
      vi.unstubAllGlobals()
    }
  })
})
