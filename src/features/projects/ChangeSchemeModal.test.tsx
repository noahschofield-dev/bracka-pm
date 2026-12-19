import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TypeUsage } from '../../../shared/hierarchy.ts'
import { ApiError } from '../../lib/api'
import { otherScheme, project, scheme } from '../../test/fixtures'
import * as api from './api'
import ChangeSchemeModal from './ChangeSchemeModal'

vi.mock('./api')

const usage: TypeUsage[] = [
  { typeId: 't-story', name: 'Story', count: 3 },
  { typeId: 't-task', name: 'Task', count: 2 },
]
const switched = { ...project, schemeId: 'sch-2' }

function setup(props: Partial<React.ComponentProps<typeof ChangeSchemeModal>> = {}) {
  const onSaved = vi.fn()
  const onClose = vi.fn()
  render(
    <ChangeSchemeModal open project={project} schemes={[scheme, otherScheme]} onClose={onClose} onSaved={onSaved} {...props} />,
  )
  return { onSaved, onClose }
}
const button = () => screen.getByRole('button', { name: /^Chang(e scheme|ing)/ })
const picker = () => screen.getByLabelText('Hierarchy scheme') as HTMLSelectElement
const field = (name: string) => screen.getByLabelText(name) as HTMLSelectElement

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.getTypeUsage).mockResolvedValue(usage)
})

describe('ChangeSchemeModal', () => {
  it('has the project name in the title, focuses the scheme select and marks the current scheme', async () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Hierarchy of Bracka' })).toBeInTheDocument()
    await waitFor(() => expect(picker()).toHaveFocus())
    expect(Array.from(picker().options).map((o) => o.textContent)).toEqual(['Default scheme (current)', 'Phased scheme'])
    expect(picker().value).toBe('sch-1')
    expect(api.getTypeUsage).toHaveBeenCalledWith('p-brk')
  })

  it('E37: nothing changed -> no mapping and "Change scheme" is disabled', async () => {
    setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    expect(button()).toBeDisabled()
    expect(screen.queryByLabelText('Story (3 issues)')).not.toBeInTheDocument()
  })

  it('E37: another scheme shows the mapping; same-named types are preselected, others blank; the button waits until all are chosen', async () => {
    const user = userEvent.setup()
    setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    expect(await screen.findByLabelText('Story (3 issues)')).toHaveValue('')
    expect(field('Task (2 issues)')).toHaveValue('t2-task')
    expect(button()).toBeDisabled()
    await user.selectOptions(field('Story (3 issues)'), 't2-phase')
    expect(button()).toBeEnabled()
  })

  it('E37: going back to the current scheme disables it again and hides the mapping', async () => {
    const user = userEvent.setup()
    setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    await user.selectOptions(await screen.findByLabelText('Story (3 issues)'), 't2-phase')
    expect(button()).toBeEnabled()
    await user.selectOptions(picker(), 'sch-1')
    expect(button()).toBeDisabled()
    expect(screen.queryByLabelText('Story (3 issues)')).not.toBeInTheDocument()
  })

  it('E37: choosing a scheme resets the mapping to the suggestion', async () => {
    const user = userEvent.setup()
    setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    await user.selectOptions(await screen.findByLabelText('Story (3 issues)'), 't2-phase')
    await user.selectOptions(picker(), 'sch-1')
    await user.selectOptions(picker(), 'sch-2')
    expect(field('Story (3 issues)')).toHaveValue('')
  })

  it('the button stays disabled while the usage is loading', async () => {
    const user = userEvent.setup()
    let resolve!: (u: TypeUsage[]) => void
    vi.mocked(api.getTypeUsage).mockReturnValue(new Promise((r) => (resolve = r)))
    setup()
    await user.selectOptions(picker(), 'sch-2')
    expect(button()).toBeDisabled()
    resolve(usage)
    expect(await screen.findByLabelText('Story (3 issues)')).toBeInTheDocument()
  })

  it('a project with no items shows no mapping and sends only the scheme id', async () => {
    const user = userEvent.setup()
    vi.mocked(api.getTypeUsage).mockResolvedValue([])
    vi.mocked(api.switchScheme).mockResolvedValue(switched)
    const { onSaved } = setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    expect(screen.queryByLabelText(/issues?\)/)).not.toBeInTheDocument()
    await user.click(button())
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(switched))
    expect(api.switchScheme).toHaveBeenCalledWith('p-brk', { schemeId: 'sch-2' })
  })

  it('E37: submits the chosen mapping', async () => {
    const user = userEvent.setup()
    vi.mocked(api.switchScheme).mockResolvedValue(switched)
    const { onSaved } = setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    await user.selectOptions(await screen.findByLabelText('Story (3 issues)'), 't2-phase')
    await user.click(button())
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(switched))
    expect(api.switchScheme).toHaveBeenCalledWith('p-brk', { schemeId: 'sch-2', typeMap: { 't-story': 't2-phase', 't-task': 't2-task' } })
  })

  it('E38: a refused switch shows the ConflictAlert with "Show me (N)", keeps the mapping, and a retry works', async () => {
    const user = userEvent.setup()
    vi.mocked(api.switchScheme)
      .mockRejectedValueOnce(
        new ApiError(`Can't switch Bracka to "Phased scheme": 2 issues would no longer be one level below their parent.`, 400, {
          conflicts: { count: 2, issues: [{ id: 'a', key: 'BRK-4', number: 4, title: 'Login' }, { id: 'b', key: 'BRK-5', number: 5, title: 'Logout' }] },
        }),
      )
      .mockResolvedValueOnce(switched)
    const { onSaved } = setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    await user.selectOptions(await screen.findByLabelText('Story (3 issues)'), 't2-phase')
    await user.click(button())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(`Can't switch Bracka to "Phased scheme"`)
    await user.click(within(alert).getByRole('button', { name: 'Show me (2)' }))
    expect(within(alert).getByText('BRK-4 Login')).toBeInTheDocument()
    // The mapping is kept, so fixing one choice and retrying works.
    expect(field('Story (3 issues)')).toHaveValue('t2-phase')
    expect(field('Task (2 issues)')).toHaveValue('t2-task')
    await user.selectOptions(field('Story (3 issues)'), 't2-task')
    await user.click(button())
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(switched))
    expect(api.switchScheme).toHaveBeenCalledTimes(2)
    expect(api.switchScheme).toHaveBeenLastCalledWith('p-brk', { schemeId: 'sch-2', typeMap: { 't-story': 't2-task', 't-task': 't2-task' } })
  })

  it('E38: a double click sends one request', async () => {
    const user = userEvent.setup()
    let resolve!: (p: typeof switched) => void
    vi.mocked(api.switchScheme).mockReturnValue(new Promise((r) => (resolve = r)))
    setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    await user.selectOptions(await screen.findByLabelText('Story (3 issues)'), 't2-phase')
    await user.dblClick(button())
    expect(api.switchScheme).toHaveBeenCalledTimes(1)
    resolve(switched)
  })

  it('a typeMap error is shown and the usage is reloaded so a new type can be mapped', async () => {
    const user = userEvent.setup()
    vi.mocked(api.switchScheme).mockRejectedValueOnce(new ApiError('Choose a type in "Phased scheme" for Bug (1 issue).', 400, { field: 'typeMap' }))
    setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalledTimes(1))
    await user.selectOptions(picker(), 'sch-2')
    await user.selectOptions(await screen.findByLabelText('Story (3 issues)'), 't2-phase')
    vi.mocked(api.getTypeUsage).mockResolvedValue([...usage, { typeId: 't-bug', name: 'Bug', count: 1 }])
    await user.click(button())
    expect(await screen.findByText('Choose a type in "Phased scheme" for Bug (1 issue).')).toBeInTheDocument()
    expect(await screen.findByLabelText('Bug (1 issue)')).toHaveValue('')
    expect(field('Story (3 issues)')).toHaveValue('t2-phase')
    expect(api.getTypeUsage).toHaveBeenCalledTimes(2)
  })

  it('any other error is shown under the select', async () => {
    const user = userEvent.setup()
    vi.mocked(api.getTypeUsage).mockResolvedValue([])
    vi.mocked(api.switchScheme).mockRejectedValue(new ApiError('Bracka is archived, so it can\'t be changed. Restore it first.', 400))
    setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    await user.click(button())
    expect(await screen.findByText("Bracka is archived, so it can't be changed. Restore it first.")).toBeInTheDocument()
  })

  it('a usage load failure shows the error with "Try again"', async () => {
    const user = userEvent.setup()
    vi.mocked(api.getTypeUsage).mockRejectedValueOnce(new Error('Network down')).mockResolvedValue(usage)
    setup()
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByText('Network down')).not.toBeInTheDocument())
  })

  it('schemes null -> an error and no way to submit', () => {
    setup({ schemes: null })
    expect(screen.getByRole('alert')).toHaveTextContent("The hierarchy schemes couldn't be loaded.")
    expect(button()).toBeDisabled()
  })

  it('R1: schemes still loading shows a status, no failure alert and no retry', () => {
    setup({ schemes: null, schemesLoading: true, onRetrySchemes: vi.fn() })
    expect(screen.getByRole('status')).toHaveTextContent('Loading the hierarchy schemes')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it('R1: a scheme load failure shows the real error and "Try again", which calls onRetrySchemes', async () => {
    const user = userEvent.setup()
    const onRetrySchemes = vi.fn()
    setup({ schemes: null, schemesError: 'Network down', onRetrySchemes })
    expect(screen.getByRole('alert')).toHaveTextContent('Network down')
    expect(button()).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetrySchemes).toHaveBeenCalledTimes(1)
  })

  it('R1: failure, "Try again", then a usable select (parent reloads the schemes)', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    const onClose = vi.fn()
    const props = { open: true, project, onClose, onSaved }
    const view = render(<ChangeSchemeModal {...props} schemes={null} schemesError="Network down" onRetrySchemes={() => view.rerender(<ChangeSchemeModal {...props} schemes={null} schemesLoading />)} />)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Loading the hierarchy schemes')
    view.rerender(<ChangeSchemeModal {...props} schemes={[scheme, otherScheme]} />)
    await user.selectOptions(picker(), 'sch-2')
    expect(await screen.findByLabelText('Story (3 issues)')).toHaveValue('')
    expect(field('Task (2 issues)')).toHaveValue('t2-task')
  })

  it('S1: Task is preselected when the usage arrives after the scheme was picked', async () => {
    const user = userEvent.setup()
    let resolve!: (u: TypeUsage[]) => void
    vi.mocked(api.getTypeUsage).mockReturnValue(new Promise((r) => (resolve = r)))
    setup()
    await user.selectOptions(picker(), 'sch-2')
    expect(button()).toBeDisabled()
    expect(screen.queryByLabelText('Task (2 issues)')).not.toBeInTheDocument()
    resolve(usage)
    expect(await screen.findByLabelText('Task (2 issues)')).toHaveValue('t2-task')
    expect(field('Story (3 issues)')).toHaveValue('')
    expect(button()).toBeDisabled()
  })

  it('S1: Task is preselected after the usage failed and "Try again" loaded it', async () => {
    const user = userEvent.setup()
    vi.mocked(api.getTypeUsage).mockRejectedValueOnce(new Error('Network down')).mockResolvedValue(usage)
    setup()
    await screen.findByRole('alert')
    await user.selectOptions(picker(), 'sch-2')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Task (2 issues)')).toHaveValue('t2-task')
    expect(field('Story (3 issues)')).toHaveValue('')
  })

  it('S1: a choice made over the suggestion is not overwritten when the usage reloads', async () => {
    const user = userEvent.setup()
    vi.mocked(api.switchScheme).mockRejectedValueOnce(new ApiError('Choose a type in "Phased scheme" for Bug (1 issue).', 400, { field: 'typeMap' }))
    setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalledTimes(1))
    await user.selectOptions(picker(), 'sch-2')
    await user.selectOptions(await screen.findByLabelText('Story (3 issues)'), 't2-phase')
    // The user overrides the suggested Task mapping.
    await user.selectOptions(field('Task (2 issues)'), 't2-phase')
    vi.mocked(api.getTypeUsage).mockResolvedValue([...usage, { typeId: 't-bug', name: 'Bug', count: 1 }])
    await user.click(button())
    expect(await screen.findByLabelText('Bug (1 issue)')).toHaveValue('')
    expect(field('Story (3 issues)')).toHaveValue('t2-phase')
    expect(field('Task (2 issues)')).toHaveValue('t2-phase')
  })

  it('a preselected type can be set back to "Choose a type", which disables the button until one is chosen', async () => {
    const user = userEvent.setup()
    setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    await user.selectOptions(await screen.findByLabelText('Story (3 issues)'), 't2-phase')
    expect(button()).toBeEnabled()
    await user.selectOptions(field('Task (2 issues)'), '')
    expect(field('Task (2 issues)')).toHaveValue('')
    expect(field('Story (3 issues)')).toHaveValue('t2-phase')
    expect(button()).toBeDisabled()
    await user.selectOptions(field('Task (2 issues)'), 't2-task')
    expect(button()).toBeEnabled()
  })

  it('S1: the user choice is sent, not the suggestion', async () => {
    const user = userEvent.setup()
    vi.mocked(api.switchScheme).mockResolvedValue(switched)
    const { onSaved } = setup()
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    await user.selectOptions(await screen.findByLabelText('Story (3 issues)'), 't2-phase')
    await user.selectOptions(field('Task (2 issues)'), 't2-phase')
    await user.click(button())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(api.switchScheme).toHaveBeenCalledWith('p-brk', { schemeId: 'sch-2', typeMap: { 't-story': 't2-phase', 't-task': 't2-phase' } })
  })

  it('S1: choices do not leak when the scheme changes: back and forth restores only the suggestion', async () => {
    const user = userEvent.setup()
    setup({ schemes: [scheme, otherScheme, { ...otherScheme, id: 'sch-3', name: 'Third scheme' }] })
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'sch-2')
    await user.selectOptions(await screen.findByLabelText('Story (3 issues)'), 't2-phase')
    await user.selectOptions(field('Task (2 issues)'), 't2-phase')
    await user.selectOptions(picker(), 'sch-3')
    expect(field('Story (3 issues)')).toHaveValue('')
    expect(field('Task (2 issues)')).toHaveValue('t2-task')
  })

  it('E42: Cancel closes without a request', async () => {
    const user = userEvent.setup()
    const { onClose } = setup()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
    expect(api.switchScheme).not.toHaveBeenCalled()
  })
})
