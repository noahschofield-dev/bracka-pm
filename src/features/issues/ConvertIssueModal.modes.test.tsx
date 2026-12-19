// E28: the "Make subtask of…" parent choices in flexible and free schemes.
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import { flexibleScheme, freeScheme, makeIssue } from '../../test/fixtures'
import ConvertIssueModal from './ConvertIssueModal'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

const labels = () => Array.from((screen.getByLabelText('Parent') as HTMLSelectElement).options).map((o) => o.textContent)

describe('ConvertIssueModal in other modes', () => {
  it('flexible: a Sub-task can move under an Epic or a Task', () => {
    const epic = makeIssue({ id: 'e', number: 1, title: 'Epic one', typeId: 't4-epic' })
    const task = makeIssue({ id: 't', number: 2, title: 'Task one', typeId: 't4-task', parentId: 'e' })
    const sub = makeIssue({ id: 's', number: 3, title: 'Sub one', typeId: 't4-sub', parentId: 't' })
    render(<ConvertIssueModal open kind="subtask" issue={sub} issues={[epic, task, sub]} hierarchy={flexibleScheme} onClose={vi.fn()} onSubmit={vi.fn()} />)
    expect(labels()).toEqual(['None', 'BRK-2 Task one', 'BRK-1 Epic one'])
  })

  it('free: every item except itself and its descendants; the current parent is offered', () => {
    const a = makeIssue({ id: 'a', number: 1, title: 'Item A', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, title: 'Item B', typeId: 't3-task', parentId: 'a' })
    const c = makeIssue({ id: 'c', number: 3, title: 'Item C', typeId: 't3-task', parentId: 'b' })
    const d = makeIssue({ id: 'd', number: 4, title: 'Item D', typeId: 't3-task' })
    render(<ConvertIssueModal open kind="subtask" issue={b} issues={[a, b, c, d]} hierarchy={freeScheme} onClose={vi.fn()} onSubmit={vi.fn()} />)
    expect(labels()).toEqual(['None', 'BRK-4 Item D', 'BRK-1 Item A'])
    expect((screen.getByLabelText('Parent') as HTMLSelectElement).value).toBe('a')
  })

  it('free with a max depth: parents that would go over the limit are left out, the current parent stays', () => {
    const limited: Hierarchy = { ...freeScheme, maxDepth: 3 }
    const a = makeIssue({ id: 'a', number: 1, title: 'Item A', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, title: 'Item B', typeId: 't3-task', parentId: 'a' })
    const c = makeIssue({ id: 'c', number: 3, title: 'Item C', typeId: 't3-task', parentId: 'b' })
    const d = makeIssue({ id: 'd', number: 4, title: 'Item D', typeId: 't3-task' })
    const e = makeIssue({ id: 'e', number: 5, title: 'Item E', typeId: 't3-task' })
    // Moving E (1 level): under C would make 4 levels, so C is left out.
    render(<ConvertIssueModal open kind="subtask" issue={e} issues={[a, b, c, d, e]} hierarchy={limited} onClose={vi.fn()} onSubmit={vi.fn()} />)
    expect(labels()).toEqual(['None', 'BRK-4 Item D', 'BRK-2 Item B', 'BRK-1 Item A'])
  })
})
