import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ada, bob, scheme, users, workflow } from '../../test/fixtures'
import { DEFAULT_COLUMN_STATE } from './listColumns'
import { EMPTY_LIST_QUERY, type ListQuery } from './listQuery'
import ListToolbar from './ListToolbar'

vi.mock('../issues/fields', async () => await import('../../test/fakeFields'))

function setup(query: Partial<ListQuery> = {}, props: Partial<React.ComponentProps<typeof ListToolbar>> = {}) {
  const onChange = vi.fn()
  const full: ListQuery = { ...EMPTY_LIST_QUERY, ...query }
  const utils = render(
    <ListToolbar
      query={full}
      onChange={onChange}
      hierarchies={[scheme]}
      workflows={[workflow]}
      users={users}
      labels={['Backend', 'Frontend']}
      currentUser={ada}
      filtered={false}
      onExpandAll={vi.fn()}
      onCollapseAll={vi.fn()}
      columns={DEFAULT_COLUMN_STATE}
      onColumnsChange={vi.fn()}
      {...props}
    />,
  )
  return { onChange, ...utils, query: full }
}

describe('ListToolbar search', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => vi.useRealTimers())

  it('applies the search 250ms after the last keystroke', () => {
    const { onChange } = setup()
    const input = screen.getByLabelText('Search')
    fireEvent.change(input, { target: { value: 'log' } })
    act(() => void vi.advanceTimersByTime(200))
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'login' } })
    act(() => void vi.advanceTimersByTime(200))
    expect(onChange).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(60))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_LIST_QUERY, q: 'login' })
  })

  it('Enter applies at once', () => {
    const { onChange } = setup()
    const input = screen.getByLabelText('Search')
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_LIST_QUERY, q: 'abc' })
  })

  it('Escape on a non-empty field clears it and applies', () => {
    const { onChange } = setup({ q: 'abc' })
    const input = screen.getByLabelText('Search') as HTMLInputElement
    expect(input.value).toBe('abc')
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(input.value).toBe('')
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_LIST_QUERY, q: '' })
  })

  it('the text follows a query changed from outside', () => {
    const { rerender, onChange, query } = setup({ q: 'abc' })
    rerender(
      <ListToolbar
        query={{ ...query, q: '' }}
        onChange={onChange}
        hierarchies={[scheme]}
        workflows={[workflow]}
        users={users}
        labels={[]}
        currentUser={ada}
        filtered={false}
        onExpandAll={vi.fn()}
        onCollapseAll={vi.fn()}
        columns={DEFAULT_COLUMN_STATE}
        onColumnsChange={vi.fn()}
      />,
    )
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('')
  })
})

describe('ListToolbar filters', () => {
  it('each filter calls onChange with the right query', async () => {
    const { onChange } = setup()
    const pick = async (label: string, ...names: string[]) => {
      await userEvent.selectOptions(screen.getByLabelText(label), names)
    }
    await pick('Type', 'Story')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, types: ['t-story'] })
    await pick('Status', 'Done')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, statuses: ['st-done'] })
    await pick('Assignee', 'Me')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, assignees: ['me'] })
    await pick('Priority', 'High')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, priorities: ['high'] })
    await pick('Label', 'Frontend')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, labels: ['Frontend'] })
    await pick('Due', 'Overdue')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, due: 'overdue' })
    await pick('Due', 'Due this week')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, due: 'week' })
    await pick('Sort by', 'Due')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, sort: 'dueDate' })
  })

  it('the assignee filter offers Me, Unassigned and every user', () => {
    setup()
    const options = Array.from((screen.getByLabelText('Assignee') as HTMLSelectElement).options).map((o) => o.textContent)
    expect(options).toEqual(['Me', 'Unassigned', ada.name, bob.name])
  })

  it('Me is left out when there is no current user', () => {
    setup({}, { currentUser: null })
    const options = Array.from((screen.getByLabelText('Assignee') as HTMLSelectElement).options).map((o) => o.textContent)
    expect(options).not.toContain('Me')
  })

  it('Type is disabled when the hierarchies are null', () => {
    setup({}, { hierarchies: null })
    expect(screen.getByLabelText('Type')).toBeDisabled()
  })

  it('selecting "Any due date" clears due; "Manual order" clears sort', async () => {
    const { onChange } = setup({ due: 'week', sort: 'key' })
    await userEvent.selectOptions(screen.getByLabelText('Due'), 'Any due date')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, due: null, sort: 'key' })
    await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'Manual order')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, due: 'week', sort: null })
  })
})

describe('ListToolbar sort, clear and expand', () => {
  it('the direction toggle is disabled with Manual order, enabled and flips with a sort', async () => {
    const first = setup()
    const toggle = screen.getByRole('button', { name: 'Sort direction: ascending' })
    expect(toggle).toBeDisabled()
    first.unmount()
    const { onChange } = setup({ sort: 'dueDate' })
    await userEvent.click(screen.getByRole('button', { name: 'Sort direction: ascending' }))
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_LIST_QUERY, sort: 'dueDate', dir: 'desc' })
  })

  it('descending shows its own label', () => {
    setup({ sort: 'key', dir: 'desc' })
    expect(screen.getByRole('button', { name: 'Sort direction: descending' })).toBeEnabled()
    expect(screen.getByText('Descending')).toBeInTheDocument()
  })

  it('Clear filters appears only when filtered, clears q and filters, and keeps the sort', async () => {
    const none = setup()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
    none.unmount()
    const { onChange } = setup(
      { q: 'x', statuses: ['st-done'], labels: ['a'], due: 'week', sort: 'key', dir: 'desc' },
      { filtered: true },
    )
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_LIST_QUERY, sort: 'key', dir: 'desc' })
  })

  it('Expand all and Collapse all call their handlers; both are disabled with a hint while filtered', async () => {
    const onExpandAll = vi.fn()
    const onCollapseAll = vi.fn()
    const first = setup({}, { onExpandAll, onCollapseAll })
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(onExpandAll).toHaveBeenCalledTimes(1)
    expect(onCollapseAll).toHaveBeenCalledTimes(1)
    first.unmount()
    setup({ q: 'x' }, { filtered: true })
    for (const name of ['Expand all', 'Collapse all']) {
      const button = screen.getByRole('button', { name })
      expect(button).toBeDisabled()
      expect(button).toHaveAttribute('title', 'Clear the search and filters to expand or collapse everything')
    }
  })

  it('E87: every control has an accessible name', () => {
    setup()
    for (const name of ['Search', 'Type', 'Status', 'Assignee', 'Priority', 'Label', 'Due', 'Sort by']) {
      expect(screen.getByLabelText(name)).toBeInTheDocument()
    }
    expect(screen.getByRole('search', { name: 'Search and filter issues' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Columns' })).toBeInTheDocument()
  })
})
