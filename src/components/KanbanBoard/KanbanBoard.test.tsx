import { render, waitFor } from '@testing-library/react'
import { forwardRef, useImperativeHandle, useRef, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeIssue, otherWorkflow, project, strictWorkflow, workflow } from '../../test/fixtures'
import type { Workflow } from '../../../shared/workflow.ts'
import KanbanBoard from './KanbanBoard'

// Syncfusion's Kanban doesn't run in jsdom. This stand-in records the props the board gives it and renders each
// column's header template, so the tests can call its handlers the way the library would.
const captured = vi.hoisted(() => ({ board: null as null | Record<string, unknown>, templates: {} as Record<string, unknown>, mounts: 0, refreshes: 0, element: null as HTMLElement | null }))

vi.mock('@syncfusion/ej2-react-kanban', async () => {
  const React = await import('react')
  return {
    ColumnsDirective: ({ children }: { children?: ReactNode }) => <div data-testid="columns">{children}</div>,
    ColumnDirective: (props: { headerText: string; keyField: string; template?: () => ReactNode }) => {
      captured.templates[props.keyField] = props.template
      return (
      <div data-testid="column" data-key={props.keyField} data-header={props.headerText} data-has-template={String(!!props.template)}>
        {props.template?.()}
      </div>
      )
    },
    KanbanComponent: forwardRef(function Fake(props: Record<string, unknown> & { children?: ReactNode }, ref) {
      const el = useRef<HTMLDivElement>(null)
      React.useEffect(() => {
        captured.mounts += 1
      }, [])
      captured.board = props
      useImperativeHandle(ref, () => ({
        get element() {
          return el.current
        },
        refresh: () => {
          captured.refreshes += 1
        },
      }))
      return (
        <div ref={el} data-testid="board">
          {props.children}
        </div>
      )
    }),
  }
})

beforeEach(() => {
  captured.board = null
  captured.templates = {}
  captured.mounts = 0
  captured.refreshes = 0
})

const todo = makeIssue({ id: 'a', key: 'BRK-1', title: 'A' })
const done = makeIssue({ id: 'b', key: 'BRK-2', title: 'B', statusId: 'st-done', statusCategory: 'done' })
const foreign = makeIssue({ id: 'f', key: 'HR-3', title: 'F', statusId: 'st2-review', statusCategory: 'in_progress' })

type Props = Partial<React.ComponentProps<typeof KanbanBoard>>
function setup(props: Props = {}) {
  const onMoveIssue = vi.fn()
  const onMoveRefused = vi.fn()
  const view = render(
    <KanbanBoard
      issues={[todo, done, foreign]}
      hierarchies={null}
      users={null}
      groupBy="none"
      projectId="p-brk"
      sections={project.sections}
      workflow={workflow}
      workflows={[workflow, otherWorkflow]}
      onMoveIssue={onMoveIssue}
      onMoveRefused={onMoveRefused}
      onOpenIssue={vi.fn()}
      {...props}
    />,
  )
  return { ...view, onMoveIssue, onMoveRefused }
}
const board = () => captured.board as Record<string, (...args: never[]) => void> & Record<string, unknown>
const dragStop = (data: Record<string, unknown>[]) => {
  const args = { data, cancel: false }
  board().dragStop(args as never)
  return args
}

describe('KanbanBoard columns', () => {
  it('E35: one column per status in order, each with a template, a dot, the name and its count; an empty column still shows', () => {
    const { getAllByTestId } = setup()
    const columns = getAllByTestId('column')
    expect(columns.map((c) => c.getAttribute('data-key'))).toEqual(['st-todo', 'st-progress', 'st-done'])
    expect(columns.every((c) => c.getAttribute('data-has-template') === 'true')).toBe(true)
    // BRK-1 in To do, HR-3 (foreign "In review") in In progress, BRK-2 in Done.
    expect(columns.map((c) => c.querySelector('.column-header__title')?.textContent)).toEqual(['To do', 'In progress', 'Done'])
    expect(columns.map((c) => c.querySelector('.column-header__count')?.textContent)).toEqual(['1', '1', '1'])
    expect(columns[0].querySelector('.status-dot')).toHaveAttribute('aria-hidden', 'true')
  })

  it('E35: a column nobody is in shows 0', () => {
    const { getAllByTestId } = setup({ issues: [todo] })
    expect(getAllByTestId('column').map((c) => c.querySelector('.column-header__count')?.textContent)).toEqual(['1', '0', '0'])
  })

  it('E35: the board uses the status id as the card key and shows the other workflow\'s columns when given it', () => {
    const { getAllByTestId } = setup({ workflow: otherWorkflow, issues: [] })
    expect(board().keyField).toBe('columnId')
    expect(getAllByTestId('column').map((c) => c.querySelector('.column-header__title')?.textContent)).toEqual(['Draft', 'In review', 'Published'])
  })

  it('E40: HTML in a status name is rendered as text in the header, and every column keeps its template', () => {
    const evil: Workflow = {
      ...workflow,
      statuses: workflow.statuses.map((s, i) => (i === 0 ? { ...s, name: '<img src=x onerror=alert(1)>' } : s)),
    }
    const { getAllByTestId, container } = setup({ workflow: evil, workflows: [evil], issues: [] })
    const first = getAllByTestId('column')[0]
    expect(first.querySelector('.column-header__title')?.textContent).toBe('<img src=x onerror=alert(1)>')
    expect(container.querySelector('img')).toBeNull()
    expect(first.getAttribute('data-has-template')).toBe('true')
  })

  it('E35: a foreign card is placed in the matching column (columnId) with its own status name', () => {
    setup()
    const cards = board().dataSource as unknown as { id: string; columnId: string; foreignStatus: string | null }[]
    expect(cards.find((c) => c.id === 'f')).toMatchObject({ columnId: 'st-progress', foreignStatus: 'In review' })
    expect(cards.find((c) => c.id === 'a')).toMatchObject({ columnId: 'st-todo', foreignStatus: null })
  })

  it('the columns scale: --board-columns carries the column count', () => {
    const { container } = setup()
    expect((container.querySelector('.kanban-board') as HTMLElement).style.getPropertyValue('--board-columns')).toBe('3')
  })

  it('changed columns build a new board (a new key), unchanged ones do not', () => {
    const { rerender } = setup()
    expect(captured.mounts).toBe(1)
    const props = {
      issues: [todo, done, foreign],
      hierarchies: null,
      users: null,
      groupBy: 'none' as const,
      projectId: 'p-brk',
      sections: project.sections,
      workflows: [workflow, otherWorkflow],
      onMoveIssue: vi.fn(),
      onMoveRefused: vi.fn(),
      onOpenIssue: vi.fn(),
    }
    rerender(<KanbanBoard {...props} workflow={workflow} />)
    expect(captured.mounts).toBe(1)
    const renamed: Workflow = { ...workflow, statuses: workflow.statuses.map((s, i) => (i === 1 ? { ...s, name: 'Doing' } : s)) }
    rerender(<KanbanBoard {...props} workflow={renamed} />)
    expect(captured.mounts).toBe(2)
    const recoloured: Workflow = { ...renamed, statuses: renamed.statuses.map((s, i) => (i === 0 ? { ...s, color: '#ff0000' } : s)) }
    rerender(<KanbanBoard {...props} workflow={recoloured} />)
    expect(captured.mounts).toBe(3)
    rerender(<KanbanBoard {...props} workflow={recoloured} groupBy="assignee" />)
    expect(captured.mounts).toBe(4)
  })
})

describe('R2: column templates keep their identity', () => {
  const sameProps = {
    issues: [todo, done, foreign],
    hierarchies: null,
    users: null,
    groupBy: 'none' as const,
    projectId: 'p-brk',
    sections: project.sections,
    workflows: [workflow, otherWorkflow],
    onMoveIssue: vi.fn(),
    onMoveRefused: vi.fn(),
    onOpenIssue: vi.fn(),
  }

  it('a re-render with the same workflow gives every column the same template function', () => {
    const { rerender } = setup()
    const before = { ...captured.templates }
    expect(Object.keys(before)).toEqual(['st-todo', 'st-progress', 'st-done'])
    rerender(<KanbanBoard {...sameProps} workflow={workflow} onOpenIssue={vi.fn()} />)
    Object.keys(before).forEach((key) => expect(captured.templates[key]).toBe(before[key]))
  })

  it('an equal copy of the workflow (a refetch) keeps the templates too', () => {
    const { rerender } = setup()
    const before = { ...captured.templates }
    const copy: Workflow = { ...workflow, statuses: workflow.statuses.map((s) => ({ ...s })) }
    rerender(<KanbanBoard {...sameProps} workflow={copy} />)
    Object.keys(before).forEach((key) => expect(captured.templates[key]).toBe(before[key]))
  })

  it('a changed column gets a new template (and a new board)', () => {
    const { rerender } = setup()
    const before = { ...captured.templates }
    const renamed: Workflow = { ...workflow, statuses: workflow.statuses.map((s, i) => (i === 1 ? { ...s, name: 'Doing' } : s)) }
    rerender(<KanbanBoard {...sameProps} workflow={renamed} />)
    expect(captured.templates['st-progress']).not.toBe(before['st-progress'])
  })

  it('names set back to the raw status ids by a redraw without dataBound are put right again', async () => {
    const { getByTestId } = setup()
    const root = getByTestId('board')
    const table = document.createElement('div')
    table.innerHTML = `<table class="e-content-table"><thead><tr><th id="st-todo">st-todo</th></tr></thead></table>
      <div data-key="st-done"><div class="e-card-wrapper" aria-label="st-done"></div></div>`
    root.appendChild(table)
    await waitFor(() => {
      expect(root.querySelector('th')?.textContent).toBe('To do')
      expect(root.querySelector('.e-card-wrapper')?.getAttribute('aria-label')).toBe('Done')
    })
  })
})

describe('KanbanBoard drag and drop', () => {
  it('E39: a card dropped in its own column is cancelled and nothing is sent', () => {
    const { onMoveIssue, onMoveRefused } = setup()
    const args = dragStop([{ id: 'a', columnId: 'st-todo' }])
    expect(args.cancel).toBe(true)
    board().actionComplete({ requestType: 'cardChanged', changedRecords: [] } as never)
    expect(onMoveIssue).not.toHaveBeenCalled()
    expect(onMoveRefused).not.toHaveBeenCalled()
  })

  it('E39: a foreign card dropped in the column it is drawn in is cancelled too', () => {
    const { onMoveIssue, onMoveRefused } = setup()
    expect(dragStop([{ id: 'f', columnId: 'st-progress' }]).cancel).toBe(true)
    expect(onMoveIssue).not.toHaveBeenCalled()
    expect(onMoveRefused).not.toHaveBeenCalled()
  })

  it('E36: a card dropped in another column is allowed, and the completed action sends the column\'s status id', () => {
    const { onMoveIssue } = setup()
    expect(dragStop([{ id: 'a', columnId: 'st-done' }]).cancel).toBe(false)
    board().actionComplete({ requestType: 'cardChanged', changedRecords: [{ id: 'a', columnId: 'st-done' }] } as never)
    expect(onMoveIssue).toHaveBeenCalledWith('a', 'st-done')
  })

  it('E38: a foreign card dropped where its workflow has a match -> its home status is sent', () => {
    const { onMoveIssue, onMoveRefused } = setup()
    expect(dragStop([{ id: 'f', columnId: 'st-done' }]).cancel).toBe(false)
    board().actionComplete({ requestType: 'cardChanged', changedRecords: [{ id: 'f', columnId: 'st-done' }] } as never)
    expect(onMoveIssue).toHaveBeenCalledWith('f', 'st2-published')
    expect(onMoveRefused).not.toHaveBeenCalled()
  })

  it('E38: a foreign card dropped where its workflow has no match -> cancelled, refused with the column, and no request', () => {
    const noProgress: Workflow = { ...otherWorkflow, statuses: otherWorkflow.statuses.filter((s) => s.category !== 'in_progress') }
    const stuck = makeIssue({ id: 's', key: 'HR-9', statusId: 'st2-published', statusCategory: 'done' })
    const { onMoveIssue, onMoveRefused } = setup({ issues: [stuck], workflows: [workflow, noProgress] })
    const args = dragStop([{ id: 's', columnId: 'st-progress' }])
    expect(args.cancel).toBe(true)
    expect(onMoveRefused).toHaveBeenCalledWith('s', 'st-progress')
    expect(onMoveIssue).not.toHaveBeenCalled()
  })

  it('a card that is not among the issues is cancelled', () => {
    setup()
    expect(dragStop([{ id: 'nope', columnId: 'st-done' }]).cancel).toBe(true)
  })

  it('actionComplete ignores other requests', () => {
    const { onMoveIssue } = setup()
    board().actionComplete({ requestType: 'something', changedRecords: [{ id: 'a', columnId: 'st-done' }] } as never)
    expect(onMoveIssue).not.toHaveBeenCalled()
  })

  it('cards are not draggable when the project is read-only', () => {
    setup({ readOnly: true })
    expect(board().allowDragAndDrop).toBe(false)
    setup()
    expect(board().allowDragAndDrop).toBe(true)
  })
})

describe('E48: accessible names set in dataBound', () => {
  it('names the hidden table headers and card lists after the status, as text', () => {
    const { getByTestId } = setup()
    const root = getByTestId('board')
    root.innerHTML = `
      <table class="e-content-table"><thead><tr>
        <th id="st-todo">st-todo</th><th id="st-progress">st-progress</th><th id="other">other</th>
      </tr></thead></table>
      <div data-key="st-done"><div class="e-card-wrapper" aria-label="st-done"></div></div>
      <div data-key="unknown"><div class="e-card-wrapper" aria-label="unknown"></div></div>`
    board().dataBound()
    const ths = Array.from(root.querySelectorAll('th')).map((th) => th.textContent)
    expect(ths).toEqual(['To do', 'In progress', 'other'])
    const lists = Array.from(root.querySelectorAll('.e-card-wrapper')).map((l) => l.getAttribute('aria-label'))
    expect(lists).toEqual(['Done', 'unknown'])
  })

  it('E40: HTML in a status name goes in as text, not markup', () => {
    const evil: Workflow = { ...workflow, statuses: workflow.statuses.map((s, i) => (i === 0 ? { ...s, name: '<b>x</b>' } : s)) }
    const { getByTestId } = setup({ workflow: evil, workflows: [evil], issues: [] })
    const root = getByTestId('board')
    root.innerHTML = '<table class="e-content-table"><thead><tr><th id="st-todo">st-todo</th></tr></thead></table>'
    board().dataBound()
    expect(root.querySelector('th')?.textContent).toBe('<b>x</b>')
    expect(root.querySelector('th b')).toBeNull()
  })
})

describe('transitions: marking refused columns (E20 to E23)', () => {
  const REFUSED = 'is-drop-refused'
  const strictOther: Workflow = {
    ...otherWorkflow,
    name: 'Content',
    enforceTransitions: true,
    transitions: [
      { fromId: 'st2-draft', toId: 'st2-review' },
      { fromId: 'st2-review', toId: 'st2-published' },
    ],
  }
  const dragStart = (data: Record<string, unknown>[]) => {
    const args = { data, cancel: false }
    board().dragStart(args as never)
    return args
  }
  /** Header cells, column cells of a plain row, a swimlane row, and a card: all carry data-key. */
  function fillBoard(root: HTMLElement) {
    const keys = ['st-todo', 'st-progress', 'st-done']
    root.innerHTML = `
      <table><thead><tr>${keys.map((k) => `<th class="e-header-cells" data-key="${k}">${k}</th>`).join('')}</tr></thead>
      <tbody>
        <tr class="e-content-row e-swimlane-row"><td class="e-content-cells" data-key="st-done">lane</td></tr>
        <tr class="e-content-row">${keys.map((k) => `<td class="e-content-cells" data-key="${k}"><div class="e-card" data-key="${k}"></div></td>`).join('')}</tr>
      </tbody></table>`
  }
  const marked = (root: HTMLElement) =>
    Array.from(root.querySelectorAll(`.${REFUSED}`)).map((el) => `${el.tagName.toLowerCase()}.${el.getAttribute('data-key')}`)
  const plain = makeIssue({ id: 'a', key: 'BRK-1', title: 'A' })
  const mid = makeIssue({ id: 'm', key: 'BRK-5', title: 'M', statusId: 'st-progress', statusCategory: 'in_progress' })

  it('E20: dragging a card marks only the refused columns, in the header and the column cells, and not cards or lanes', () => {
    const { getByTestId } = setup({ workflow: strictWorkflow, workflows: [strictWorkflow], issues: [plain] })
    const root = getByTestId('board')
    fillBoard(root)
    dragStart([{ id: 'a', columnId: 'st-todo' }])
    expect(marked(root).sort()).toEqual(['td.st-done', 'th.st-done'])
    // Not the lane cell, not the card.
    expect(root.querySelector('.e-swimlane-row .e-content-cells')).not.toHaveClass(REFUSED)
    expect(root.querySelector('.e-card[data-key="st-done"]')).not.toHaveClass(REFUSED)
  })

  it('E20: the card\'s own column is never marked, and allowed columns are not', () => {
    const { getByTestId } = setup({ workflow: strictWorkflow, workflows: [strictWorkflow], issues: [mid] })
    const root = getByTestId('board')
    fillBoard(root)
    dragStart([{ id: 'm', columnId: 'st-progress' }])
    expect(marked(root)).toEqual([])
    // A card in Done has no way out in the strict fixture: To do and In progress are both marked, Done is its own.
    const doneCard = makeIssue({ id: 'd', key: 'BRK-6', title: 'D', statusId: 'st-done', statusCategory: 'done' })
    const second = setup({ workflow: strictWorkflow, workflows: [strictWorkflow], issues: [doneCard] })
    const root2 = second.getAllByTestId('board').at(-1)!
    fillBoard(root2)
    dragStart([{ id: 'd', columnId: 'st-done' }])
    expect(marked(root2).sort()).toEqual(['td.st-progress', 'td.st-todo', 'th.st-progress', 'th.st-todo'])
  })

  it('E20: the marks go after a drop, after a refused drop and after Escape (a drag stop with no data)', () => {
    const { getByTestId } = setup({ workflow: strictWorkflow, workflows: [strictWorkflow], issues: [plain] })
    const root = getByTestId('board')
    for (const data of [[{ id: 'a', columnId: 'st-progress' }], [{ id: 'a', columnId: 'st-done' }], []]) {
      fillBoard(root)
      dragStart([{ id: 'a', columnId: 'st-todo' }])
      expect(marked(root).length).toBeGreaterThan(0)
      dragStop(data)
      expect(marked(root)).toEqual([])
    }
  })

  it('E20: a stale mark from an earlier drag is cleared when the next drag starts', () => {
    const { getByTestId } = setup({ workflow: strictWorkflow, workflows: [strictWorkflow], issues: [plain, mid] })
    const root = getByTestId('board')
    fillBoard(root)
    dragStart([{ id: 'a', columnId: 'st-todo' }])
    expect(marked(root)).toHaveLength(2)
    dragStart([{ id: 'm', columnId: 'st-progress' }])
    expect(marked(root)).toEqual([])
  })

  it('E22: with the rule off nothing is marked', () => {
    const { getByTestId } = setup({ issues: [plain, done] })
    const root = getByTestId('board')
    fillBoard(root)
    dragStart([{ id: 'a', columnId: 'st-todo' }])
    expect(marked(root)).toEqual([])
  })

  it('E20: no marking happens through React state: dragging does not re-render or rebuild the board', () => {
    const { getByTestId } = setup({ workflow: strictWorkflow, workflows: [strictWorkflow], issues: [plain] })
    const root = getByTestId('board')
    fillBoard(root)
    const mounts = captured.mounts
    const refreshes = captured.refreshes
    dragStart([{ id: 'a', columnId: 'st-todo' }])
    expect(captured.mounts).toBe(mounts)
    expect(captured.refreshes).toBe(refreshes)
  })

  it('E20: dragStart tolerates a drag with no data and a card that is not among the issues', () => {
    const { getByTestId } = setup({ workflow: strictWorkflow, workflows: [strictWorkflow], issues: [plain] })
    const root = getByTestId('board')
    fillBoard(root)
    expect(() => dragStart([])).not.toThrow()
    expect(() => dragStart([{ id: 'nope', columnId: 'st-todo' }])).not.toThrow()
    expect(marked(root)).toEqual([])
  })

  it('E21: dropping on a refused column cancels the card and reports the move, and sends nothing', () => {
    const { onMoveIssue, onMoveRefused } = setup({ workflow: strictWorkflow, workflows: [strictWorkflow], issues: [plain] })
    const args = dragStop([{ id: 'a', columnId: 'st-done' }])
    expect(args.cancel).toBe(true)
    expect(onMoveRefused).toHaveBeenCalledWith('a', 'st-done')
    board().actionComplete({ requestType: 'cardChanged', changedRecords: [] } as never)
    expect(onMoveIssue).not.toHaveBeenCalled()
  })

  it('E22: dropping on an allowed column is saved as today', () => {
    const { onMoveIssue, onMoveRefused } = setup({ workflow: strictWorkflow, workflows: [strictWorkflow], issues: [plain] })
    expect(dragStop([{ id: 'a', columnId: 'st-progress' }]).cancel).toBe(false)
    board().actionComplete({ requestType: 'cardChanged', changedRecords: [{ id: 'a', columnId: 'st-progress' }] } as never)
    expect(onMoveIssue).toHaveBeenCalledWith('a', 'st-progress')
    expect(onMoveRefused).not.toHaveBeenCalled()
  })

  it('E23: a card of another workflow is marked by its own workflow\'s rule', () => {
    const draft = makeIssue({ id: 'f', key: 'HR-3', title: 'F', statusId: 'st2-draft', statusCategory: 'todo' })
    const { getByTestId } = setup({ workflows: [workflow, strictOther], issues: [draft] })
    const root = getByTestId('board')
    fillBoard(root)
    dragStart([{ id: 'f', columnId: 'st-todo' }])
    // Draft -> Review (In progress column) is allowed; Draft -> Published (Done column) is not.
    expect(marked(root).sort()).toEqual(['td.st-done', 'th.st-done'])
  })

  it('E23: the board\'s own rule does not mark columns for a foreign card whose workflow has the rule off', () => {
    const draft = makeIssue({ id: 'f', key: 'HR-3', title: 'F', statusId: 'st2-draft', statusCategory: 'todo' })
    const { getByTestId } = setup({ workflow: strictWorkflow, workflows: [strictWorkflow, otherWorkflow], issues: [draft] })
    const root = getByTestId('board')
    fillBoard(root)
    dragStart([{ id: 'f', columnId: 'st-todo' }])
    expect(marked(root)).toEqual([])
  })

  it('E23: a column where the card\'s workflow has no matching status is marked too, and the drop is refused', () => {
    const noProgress: Workflow = { ...otherWorkflow, statuses: otherWorkflow.statuses.filter((s) => s.category !== 'in_progress') }
    const stuck = makeIssue({ id: 's', key: 'HR-9', statusId: 'st2-published', statusCategory: 'done' })
    const { getByTestId, onMoveRefused } = setup({ issues: [stuck], workflows: [workflow, noProgress] })
    const root = getByTestId('board')
    fillBoard(root)
    dragStart([{ id: 's', columnId: 'st-done' }])
    expect(marked(root).sort()).toEqual(['td.st-progress', 'th.st-progress'])
    expect(dragStop([{ id: 's', columnId: 'st-progress' }]).cancel).toBe(true)
    expect(onMoveRefused).toHaveBeenCalledWith('s', 'st-progress')
  })

  it('E23: the drop of a foreign card on a column its workflow refuses is cancelled and reported', () => {
    const draft = makeIssue({ id: 'f', key: 'HR-3', title: 'F', statusId: 'st2-draft', statusCategory: 'todo' })
    const { onMoveIssue, onMoveRefused } = setup({ workflows: [workflow, strictOther], issues: [draft] })
    expect(dragStop([{ id: 'f', columnId: 'st-done' }]).cancel).toBe(true)
    expect(onMoveRefused).toHaveBeenCalledWith('f', 'st-done')
    expect(onMoveIssue).not.toHaveBeenCalled()
  })
})
