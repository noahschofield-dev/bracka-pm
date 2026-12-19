import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ada, otherScheme, scheme, users, workflow } from '../../test/fixtures'
import { DEFAULT_COLUMN_STATE } from './listColumns'
import { EMPTY_LIST_QUERY } from './listQuery'
import ListToolbar from './ListToolbar'

vi.mock('../issues/fields', async () => await import('../../test/fakeFields'))

function setup(hierarchies: React.ComponentProps<typeof ListToolbar>['hierarchies']) {
  const onChange = vi.fn()
  render(
    <ListToolbar
      query={EMPTY_LIST_QUERY}
      onChange={onChange}
      hierarchies={hierarchies}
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
  return onChange
}
const typeOptions = () => Array.from((screen.getByLabelText('Type') as HTMLSelectElement).options).map((o) => [o.textContent, o.value])

describe('ListToolbar Type filter with several schemes', () => {
  it('E34: the first scheme keeps plain names; types of other schemes carry the scheme name', () => {
    setup([scheme, otherScheme])
    expect(typeOptions()).toEqual([
      ['Epic', 't-epic'],
      ['Story', 't-story'],
      ['Task', 't-task'],
      ['Sub-task', 't-sub'],
      ['Phase (Phased scheme)', 't2-phase'],
      ['Task (Phased scheme)', 't2-task'],
    ])
  })

  it('E34: choosing the same-named type of the other scheme filters by its id', async () => {
    const onChange = setup([scheme, otherScheme])
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Task (Phased scheme)')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, types: ['t2-task'] })
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Task')
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIST_QUERY, types: ['t-task'] })
  })

  it('E34: with one scheme there is no suffix', () => {
    setup([scheme])
    expect(typeOptions().map(([label]) => label)).toEqual(['Epic', 'Story', 'Task', 'Sub-task'])
  })
})
