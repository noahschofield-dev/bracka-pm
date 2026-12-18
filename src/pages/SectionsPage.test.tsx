import { render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../../shared/project.ts'
import { ApiError } from '../lib/api'
import * as api from '../features/projects/api'
import { CurrentProjectContext, ProjectsContext, type ProjectsState } from '../features/projects/projectsContext'
import { project } from '../test/fixtures'
import SectionsPage from './SectionsPage'

vi.mock('../features/projects/api')
vi.mock('../features/issues/fields', async () => await import('../test/fakeFields'))

const three: Project = {
  ...project,
  sections: [
    { id: 's1', name: 'Untitled section', position: 0 },
    { id: 's2', name: 'Backlog', position: 1 },
    { id: 's3', name: 'Done', position: 2 },
  ],
}

function renderPage(current: Project = three) {
  const value: ProjectsState = {
    projects: [current],
    loading: false,
    error: null,
    reload: vi.fn(async () => {}),
    upsertProject: vi.fn(),
  }
  render(
    <ProjectsContext.Provider value={value}>
      <CurrentProjectContext.Provider value={current}>
        <MemoryRouter>
          <SectionsPage />
        </MemoryRouter>
      </CurrentProjectContext.Provider>
    </ProjectsContext.Provider>,
  )
  return value
}

beforeEach(() => vi.resetAllMocks())

describe('SectionsPage', () => {
  it('E41: shows the title, the sections in order, Add section and a link to the board', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: 'Bracka sections' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open board' })).toHaveAttribute('href', '/p/BRK/board')
    const list = screen.getByRole('list', { name: 'Sections of Bracka' })
    expect(within(list).getAllByRole('listitem').map((li) => li.querySelector('.sections-page__name')?.textContent)).toEqual([
      'Untitled section',
      'Backlog',
      'Done',
    ])
    expect(screen.getByRole('button', { name: 'Add section' })).toBeInTheDocument()
  })

  it('E42: every control is named after its section', () => {
    renderPage()
    for (const name of ['Untitled section', 'Backlog', 'Done']) {
      expect(screen.getByRole('button', { name: `Rename ${name}` })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: `Move ${name} up` })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: `Move ${name} down` })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: `Delete ${name}` })).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: 'Move Untitled section up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Done down' })).toBeDisabled()
  })

  it('E41: Add section opens a dialog, sends the name and swaps in the server project', async () => {
    const user = userEvent.setup()
    const next = { ...three, sections: [...three.sections, { id: 's4', name: 'Review', position: 3 }] }
    vi.mocked(api.createSection).mockResolvedValue(next)
    const value = renderPage()
    await user.click(screen.getByRole('button', { name: 'Add section' }))
    await user.type(await screen.findByLabelText('Name'), 'Review')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add section' }))
    await waitFor(() => expect(api.createSection).toHaveBeenCalledWith('p-brk', 'Review'))
    await waitFor(() => expect(value.upsertProject).toHaveBeenCalledWith(next))
    expect(screen.getByRole('status')).toHaveTextContent('Section "Review" added.')
  })

  it('E41: rename sends the new name; a server error shows in the dialog and the dialog stays open', async () => {
    const user = userEvent.setup()
    vi.mocked(api.updateSection).mockRejectedValue(new ApiError('Name must be 100 characters or fewer', 400))
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Rename Backlog' }))
    const input = await screen.findByLabelText('Name')
    expect(input).toHaveValue('Backlog')
    await user.clear(input)
    await user.type(input, 'Next')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Name must be 100 characters or fewer')).toBeInTheDocument()
    expect(api.updateSection).toHaveBeenCalledWith('p-brk', 's2', { name: 'Next' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('E41/E42: Move down sends the new position, announces it and keeps focus on the same button', async () => {
    const user = userEvent.setup()
    const reordered = {
      ...three,
      sections: [
        { id: 's2', name: 'Backlog', position: 0 },
        { id: 's1', name: 'Untitled section', position: 1 },
        { id: 's3', name: 'Done', position: 2 },
      ],
    }
    vi.mocked(api.updateSection).mockResolvedValue(reordered)
    const value = renderPage()
    const button = screen.getByRole('button', { name: 'Move Untitled section down' })
    await user.click(button)
    await waitFor(() => expect(api.updateSection).toHaveBeenCalledWith('p-brk', 's1', { position: 1 }))
    await waitFor(() => expect(value.upsertProject).toHaveBeenCalledWith(reordered))
    expect(screen.getByRole('status')).toHaveTextContent('Moved "Untitled section" to position 2 of 3.')
  })

  it('E41: a failed move shows the message in an alert and changes nothing', async () => {
    const user = userEvent.setup()
    vi.mocked(api.updateSection).mockRejectedValue(new ApiError('Position is out of range', 400))
    const value = renderPage()
    await user.click(screen.getByRole('button', { name: 'Move Backlog up' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Position is out of range')
    expect(value.upsertProject).not.toHaveBeenCalled()
  })

  it('E41: Delete asks where the work items go, preselects the first other section and sends it', async () => {
    const user = userEvent.setup()
    const after = { ...three, sections: [three.sections[0], { ...three.sections[2], position: 1 }] }
    vi.mocked(api.deleteSection).mockResolvedValue(after)
    const value = renderPage()
    await user.click(screen.getByRole('button', { name: 'Delete Backlog' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete "Backlog"?' })
    expect(within(dialog).getByText('Its work items move to the section you choose. No work items are deleted.')).toBeInTheDocument()
    const select = within(dialog).getByLabelText('Move its work items to')
    expect(Array.from((select as HTMLSelectElement).options).map((o) => o.text)).toEqual(['Untitled section', 'Done'])
    expect(select).toHaveValue('s1')
    await user.selectOptions(select, 's3')
    await user.click(within(dialog).getByRole('button', { name: 'Delete section' }))
    await waitFor(() => expect(api.deleteSection).toHaveBeenCalledWith('p-brk', 's2', 's3'))
    await waitFor(() => expect(value.upsertProject).toHaveBeenCalledWith(after))
    expect(screen.getByRole('status')).toHaveTextContent('Section "Backlog" deleted. Its work items moved to "Done".')
  })

  it('E41: a server error in the delete dialog shows under the select', async () => {
    const user = userEvent.setup()
    vi.mocked(api.deleteSection).mockRejectedValue(new ApiError('Choose another section of this project', 400))
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Delete Done' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete section' }))
    expect(await within(dialog).findByText('Choose another section of this project')).toBeInTheDocument()
  })

  it('E41: Delete is disabled with a reason when there is only one section', () => {
    renderPage({ ...project, sections: [{ id: 's1', name: 'Only', position: 0 }] })
    expect(screen.getByRole('button', { name: 'Delete Only' })).toBeDisabled()
    expect(screen.getByTitle('A project needs at least one section')).toBeInTheDocument()
  })

  it('E41: an archived project shows the names without any controls', () => {
    renderPage({ ...three, archivedAt: '2026-12-10T10:00:00.000Z' })
    expect(screen.getByText('Backlog')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText(/is archived, so its sections can't be changed/)).toBeInTheDocument()
  })

  it('E43: a 100-character section name is rendered in full', () => {
    const long = 'L'.repeat(100)
    renderPage({ ...three, sections: [{ id: 's1', name: long, position: 0 }, three.sections[1]] })
    expect(screen.getByText(long)).toBeInTheDocument()
  })
})

describe('SectionsPage: focus (E42)', () => {
  function Stateful({ initial }: { initial: Project }) {
    const [current, setCurrent] = useState(initial)
    const value: ProjectsState = {
      projects: [current],
      loading: false,
      error: null,
      reload: async () => {},
      upsertProject: setCurrent,
    }
    return (
      <ProjectsContext.Provider value={value}>
        <CurrentProjectContext.Provider value={current}>
          <MemoryRouter>
            <SectionsPage />
          </MemoryRouter>
        </CurrentProjectContext.Provider>
      </ProjectsContext.Provider>
    )
  }

  it('E42: after Move down the same button on the moved row has focus again', async () => {
    const user = userEvent.setup()
    const reordered = {
      ...three,
      sections: [
        { id: 's2', name: 'Backlog', position: 0 },
        { id: 's1', name: 'Untitled section', position: 1 },
        { id: 's3', name: 'Done', position: 2 },
      ],
    }
    vi.mocked(api.updateSection).mockResolvedValue(reordered)
    render(<Stateful initial={three} />)
    await user.click(screen.getByRole('button', { name: 'Move Untitled section down' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move Untitled section down' })).toHaveFocus())
  })

  it('E42: a section moved to the end puts focus on its Move up button, because Move down is disabled there', async () => {
    const user = userEvent.setup()
    const reordered = {
      ...three,
      sections: [
        { id: 's1', name: 'Untitled section', position: 0 },
        { id: 's3', name: 'Done', position: 1 },
        { id: 's2', name: 'Backlog', position: 2 },
      ],
    }
    vi.mocked(api.updateSection).mockResolvedValue(reordered)
    render(<Stateful initial={three} />)
    await user.click(screen.getByRole('button', { name: 'Move Backlog down' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move Backlog up' })).toHaveFocus())
  })

  it('E42: after a delete, focus goes to Add section', async () => {
    const user = userEvent.setup()
    vi.mocked(api.deleteSection).mockResolvedValue({ ...three, sections: [three.sections[0], { ...three.sections[2], position: 1 }] })
    render(<Stateful initial={three} />)
    await user.click(screen.getByRole('button', { name: 'Delete Backlog' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete section' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add section' })).toHaveFocus())
  })
})
