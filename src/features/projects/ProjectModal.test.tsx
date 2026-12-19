import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PROJECT_KEY_MESSAGE } from '../../../shared/project.ts'
import { ApiError } from '../../lib/api'
import { otherProject, project, scheme } from '../../test/fixtures'
import * as api from './api'
import ProjectModal from './ProjectModal'

vi.mock('./api')

beforeEach(() => vi.resetAllMocks())

function renderAdd(onSaved = vi.fn(), onClose = vi.fn()) {
  render(<ProjectModal schemes={[scheme]} open mode={{ kind: 'add' }} onClose={onClose} onSaved={onSaved} />)
  return { onSaved, onClose }
}

describe('ProjectModal: create', () => {
  it('requires a name and a key', () => {
    renderAdd()
    expect(screen.getByLabelText('Name')).toBeRequired()
    expect(screen.getByLabelText('Key')).toBeRequired()
  })

  it('does not submit an empty form', async () => {
    const user = userEvent.setup()
    renderAdd()
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    expect(api.createProject).not.toHaveBeenCalled()
  })

  it('E6: upper-cases the key as you type and sends the fields', async () => {
    const user = userEvent.setup()
    const { onSaved } = renderAdd()
    vi.mocked(api.createProject).mockResolvedValue(otherProject)
    await user.type(screen.getByLabelText('Name'), 'Operations')
    await user.type(screen.getByLabelText('Key'), 'ops')
    expect(screen.getByLabelText('Key')).toHaveValue('OPS')
    await user.type(screen.getByLabelText('Description'), 'Run things')
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(otherProject))
    expect(api.createProject).toHaveBeenCalledWith({
      name: 'Operations',
      key: 'OPS',
      icon: 'folder',
      color: '#4f46e5',
      schemeId: 'sch-1',
      description: 'Run things',
    })
  })

  it('limits the key to 10 characters and the name to 100', () => {
    renderAdd()
    expect(screen.getByLabelText('Key')).toHaveAttribute('maxlength', '10')
    expect(screen.getByLabelText('Name')).toHaveAttribute('maxlength', '100')
    expect(screen.getByLabelText('Description')).toHaveAttribute('maxlength', '2000')
  })

  it('E6: a server error on key appears under the Key field', async () => {
    const user = userEvent.setup()
    renderAdd()
    vi.mocked(api.createProject).mockRejectedValue(new ApiError(PROJECT_KEY_MESSAGE, 400, { field: 'key' }))
    await user.type(screen.getByLabelText('Name'), 'Ops')
    await user.type(screen.getByLabelText('Key'), 'a')
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(PROJECT_KEY_MESSAGE)
    expect(screen.getByLabelText('Key')).toHaveAccessibleDescription(/2 to 10 letters/)
  })

  it('E7: a server error on key naming another project is shown and the form stays open', async () => {
    const user = userEvent.setup()
    const { onSaved } = renderAdd()
    vi.mocked(api.createProject).mockRejectedValue(
      new ApiError('The key "BRK" is already used by Bracka.', 400, { field: 'key' }),
    )
    await user.type(screen.getByLabelText('Name'), 'Ops')
    await user.type(screen.getByLabelText('Key'), 'brk')
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText('The key "BRK" is already used by Bracka.')).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Create project' })).toBeEnabled()
  })

  it('shows an error without a field above the form', async () => {
    const user = userEvent.setup()
    renderAdd()
    vi.mocked(api.createProject).mockRejectedValue(new Error('Network down'))
    await user.type(screen.getByLabelText('Name'), 'Ops')
    await user.type(screen.getByLabelText('Key'), 'ops')
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
  })

  it('E43: a double click on Create sends one request', async () => {
    const user = userEvent.setup()
    let resolve!: (p: typeof otherProject) => void
    vi.mocked(api.createProject).mockReturnValue(new Promise((r) => (resolve = r)))
    renderAdd()
    await user.type(screen.getByLabelText('Name'), 'Ops')
    await user.type(screen.getByLabelText('Key'), 'ops')
    await user.dblClick(screen.getByRole('button', { name: 'Create project' }))
    expect(api.createProject).toHaveBeenCalledTimes(1)
    resolve(otherProject)
  })

  it('does not show the rename warning when creating', async () => {
    const user = userEvent.setup()
    renderAdd()
    await user.type(screen.getByLabelText('Key'), 'ops')
    expect(screen.queryByText(/will be renamed/)).not.toBeInTheDocument()
  })
})

describe('ProjectModal: edit', () => {
  const edit = (onSaved = vi.fn(), onClose = vi.fn()) => {
    render(<ProjectModal schemes={[scheme]} open mode={{ kind: 'edit', project }} onClose={onClose} onSaved={onSaved} />)
    return { onSaved, onClose }
  }

  it('starts with the saved values', () => {
    edit()
    expect(screen.getByLabelText('Name')).toHaveValue('Bracka')
    expect(screen.getByLabelText('Key')).toHaveValue('BRK')
    expect(screen.queryByText(/will be renamed/)).not.toBeInTheDocument()
  })

  it('E9: changing the key warns that items are renamed and the old key keeps working', async () => {
    const user = userEvent.setup()
    edit()
    await user.clear(screen.getByLabelText('Key'))
    await user.type(screen.getByLabelText('Key'), 'new')
    expect(screen.getByRole('status')).toHaveTextContent(
      'Work items will be renamed, e.g. BRK-12 becomes NEW-12. The old key keeps working.',
    )
  })

  it('E10: typing the same key back removes the warning', async () => {
    const user = userEvent.setup()
    edit()
    await user.clear(screen.getByLabelText('Key'))
    await user.type(screen.getByLabelText('Key'), 'new')
    await user.clear(screen.getByLabelText('Key'))
    await user.type(screen.getByLabelText('Key'), 'brk')
    expect(screen.queryByText(/will be renamed/)).not.toBeInTheDocument()
  })

  it('sends only the changed fields', async () => {
    const user = userEvent.setup()
    const { onSaved } = edit()
    vi.mocked(api.updateProject).mockResolvedValue({ ...project, name: 'Renamed' })
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Renamed')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(api.updateProject).toHaveBeenCalledWith('p-brk', { name: 'Renamed' })
  })

  it('sends null when the description is cleared', async () => {
    const user = userEvent.setup()
    render(
      <ProjectModal schemes={[scheme]}
        open
        mode={{ kind: 'edit', project: { ...project, description: 'Old text' } }}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    )
    vi.mocked(api.updateProject).mockResolvedValue(project)
    await user.clear(screen.getByLabelText('Description'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateProject).toHaveBeenCalledWith('p-brk', { description: null }))
  })

  it('closes without a request when nothing changed', async () => {
    const user = userEvent.setup()
    const { onClose } = edit()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.updateProject).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('E8: a retired-key error appears under Key', async () => {
    const user = userEvent.setup()
    edit()
    const message = 'The key "OLD" used to belong to Legacy, and its old links still use it. Choose another key.'
    vi.mocked(api.updateProject).mockRejectedValue(new ApiError(message, 400, { field: 'key' }))
    await user.clear(screen.getByLabelText('Key'))
    await user.type(screen.getByLabelText('Key'), 'old')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
  })

  it('E43: a double click on Save sends one request', async () => {
    const user = userEvent.setup()
    let resolve!: (p: typeof project) => void
    vi.mocked(api.updateProject).mockReturnValue(new Promise((r) => (resolve = r)))
    edit()
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Other')
    await user.dblClick(screen.getByRole('button', { name: 'Save' }))
    expect(api.updateProject).toHaveBeenCalledTimes(1)
    resolve(project)
  })
})
