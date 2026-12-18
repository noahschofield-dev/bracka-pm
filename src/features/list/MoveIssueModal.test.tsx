import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { hierarchy, makeIssue } from '../../test/fixtures'
import MoveIssueModal from './MoveIssueModal'

vi.mock('../issues/fields', async () => await import('../../test/fakeFields'))

const e1 = makeIssue({ id: 'e1', number: 1, title: 'Epic one', typeId: 't-epic' })
const e2 = makeIssue({ id: 'e2', number: 2, title: 'Epic two', typeId: 't-epic' })
const story = makeIssue({ id: 's', number: 3, title: 'The story', typeId: 't-story', parentId: 'e1' })
const other = makeIssue({ id: 't', number: 4, title: 'Other story', typeId: 't-story', parentId: 'e1' })
const issues = [e1, e2, story, other]

function setup(onMove = vi.fn(async () => {})) {
  const onClose = vi.fn()
  render(<MoveIssueModal open issue={story} issues={issues} hierarchy={hierarchy} onClose={onClose} onMove={onMove} />)
  return { onMove, onClose }
}
const parent = () => screen.getByLabelText('Parent') as HTMLSelectElement

describe('MoveIssueModal (E49)', () => {
  it('E49: titled "Move BRK-3", explains where it goes, and lists only Epic-level parents plus None', () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Move BRK-3' })).toBeInTheDocument()
    expect(screen.getByText('Choose a new parent. BRK-3 goes to the end of its children.')).toBeInTheDocument()
    const labels = Array.from(parent().options).map((o) => o.textContent)
    expect(labels[0]).toBe('None')
    expect(labels.slice(1).sort()).toEqual(['BRK-1 Epic one', 'BRK-2 Epic two'])
  })

  it('E49: starts on the current parent and Move is disabled while unchanged', () => {
    setup()
    expect(parent().value).toBe('e1')
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled()
  })

  it('E49: choosing Epic two sends parentId e2', async () => {
    const { onMove } = setup()
    await userEvent.selectOptions(parent(), 'BRK-2 Epic two')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(onMove).toHaveBeenCalledWith('e2')
    expect(onMove).toHaveBeenCalledTimes(1)
  })

  it('E49: None sends parentId null', async () => {
    const { onMove } = setup()
    await userEvent.selectOptions(parent(), 'None')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(onMove).toHaveBeenCalledWith(null)
  })

  it('E49: a server error shows under Parent and the dialog stays open', async () => {
    const { onMove, onClose } = setup(vi.fn(async () => { throw new Error('Epic two is gone') }))
    await userEvent.selectOptions(parent(), 'BRK-2 Epic two')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    const dialog = screen.getByRole('dialog', { name: 'Move BRK-3' })
    expect(await within(dialog).findByText('Epic two is gone')).toBeInTheDocument()
    expect(onMove).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled()
  })

  it('shows "Moving…" and disables the button while saving', async () => {
    let resolve!: () => void
    setup(vi.fn(() => new Promise<void>((r) => (resolve = r))))
    await userEvent.selectOptions(parent(), 'BRK-2 Epic two')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(screen.getByRole('button', { name: 'Moving…' })).toBeDisabled()
    resolve()
    expect(await screen.findByRole('button', { name: 'Move' })).toBeInTheDocument()
  })

  it('Cancel closes', async () => {
    const { onClose } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
  })
})
