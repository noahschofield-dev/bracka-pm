import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import { otherProject, otherScheme, project, scheme, workflow } from '../../test/fixtures'
import * as api from './api'
import ProjectModal from './ProjectModal'

vi.mock('./api')

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.createProject).mockResolvedValue(otherProject)
})

const renderAdd = (schemes: React.ComponentProps<typeof ProjectModal>['schemes']) =>
  render(<ProjectModal open mode={{ kind: 'add' }} schemes={schemes} onClose={() => {}} onSaved={() => {}} />)

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Name'), 'Operations')
  await user.clear(screen.getByLabelText('Key'))
  await user.type(screen.getByLabelText('Key'), 'OPS')
}

describe('ProjectModal: hierarchy scheme', () => {
  it('create: the "Hierarchy scheme" select lists every scheme with the default preselected', () => {
    renderAdd([otherScheme, scheme]) // the default is not first on purpose
    const field = screen.getByLabelText('Hierarchy scheme') as HTMLSelectElement
    expect(Array.from(field.options).map((o) => o.textContent)).toEqual(['Phased scheme', 'Default scheme'])
    expect(field.value).toBe('sch-1')
  })

  it('create: the chosen scheme is sent', async () => {
    const user = userEvent.setup()
    renderAdd([scheme, otherScheme])
    await fill(user)
    await user.selectOptions(screen.getByLabelText('Hierarchy scheme'), 'sch-2')
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(api.createProject).toHaveBeenCalled())
    expect(vi.mocked(api.createProject).mock.calls[0][0]).toMatchObject({ name: 'Operations', key: 'OPS', schemeId: 'sch-2' })
  })

  it('create: with the schemes not loaded the hint is shown and no schemeId is sent', async () => {
    const user = userEvent.setup()
    renderAdd(null)
    expect(screen.getByText("Hierarchies couldn't be loaded. The default will be used.")).toBeInTheDocument()
    expect(screen.queryByLabelText('Hierarchy scheme')).not.toBeInTheDocument()
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(api.createProject).toHaveBeenCalled())
    expect(vi.mocked(api.createProject).mock.calls[0][0]).not.toHaveProperty('schemeId')
  })

  it('S2: while the schemes load it shows "Loading hierarchies…", not the failure hint', () => {
    render(<ProjectModal open mode={{ kind: 'add' }} schemes={null} schemesLoading workflows={[workflow]} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.getByText('Loading hierarchies…')).toBeInTheDocument()
    expect(screen.queryByText(/couldn't be loaded/)).not.toBeInTheDocument()
  })

  it('S2: once loading ends with no schemes the failure hint shows', () => {
    render(<ProjectModal open mode={{ kind: 'add' }} schemes={null} schemesLoading={false} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.getByText("Hierarchies couldn't be loaded. The default will be used.")).toBeInTheDocument()
    expect(screen.queryByText('Loading hierarchies…')).not.toBeInTheDocument()
  })

  it('create: a server error on schemeId is shown under the field', async () => {
    const user = userEvent.setup()
    vi.mocked(api.createProject).mockRejectedValue(new ApiError('Scheme not found', 400, { field: 'schemeId' }))
    renderAdd([scheme])
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText('Scheme not found')).toBeInTheDocument()
  })

  it('edit: there is no scheme field (a project\'s scheme is changed from its own dialog)', () => {
    render(<ProjectModal open mode={{ kind: 'edit', project }} schemes={[scheme, otherScheme]} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.queryByLabelText('Hierarchy scheme')).not.toBeInTheDocument()
  })
})
