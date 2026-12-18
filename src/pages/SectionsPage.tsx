import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowDownIcon, ArrowUpIcon, PencilSimpleIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react'
import PageButton from '../components/Buttons/PageButton'
import PageHeader from '../components/PageHeader/PageHeader'
import type { Project, ProjectSection } from '../../shared/project.ts'
import DeleteSectionModal from '../features/projects/DeleteSectionModal'
import { updateSection } from '../features/projects/api'
import SectionModal from '../features/projects/SectionModal'
import { useCurrentProject, useProjects } from '../features/projects/projectsContext'
import './SectionsPage.scss'

type SectionModalState = {
  key: number
  open: boolean
  mode: React.ComponentProps<typeof SectionModal>['mode']
}
type DeleteModalState = { key: number; open: boolean; section: ProjectSection }

/** /p/<KEY>/sections: add, rename, reorder and delete a project's sections. */
export default function SectionsPage() {
  const project = useCurrentProject()
  const { upsertProject } = useProjects()
  const archived = project.archivedAt !== null
  const sections = project.sections

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [sectionModal, setSectionModal] = useState<SectionModalState>({ key: 0, open: false, mode: { kind: 'add' } })
  const [deleteModal, setDeleteModal] = useState<DeleteModalState | null>(null)

  const rootRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  // Which button to focus once the page settles after a move (see the effect below).
  const pendingFocus = useRef<{ primary: string; fallback: string } | null>(null)

  // A moved row's buttons are disabled while saving, so put focus back on the same button (or on its
  // opposite when that one is now disabled at the end of the list).
  useEffect(() => {
    if (busy || !pendingFocus.current) return
    const { primary, fallback } = pendingFocus.current
    pendingFocus.current = null
    const find = (key: string) => rootRef.current?.querySelector<HTMLButtonElement>(`[data-focus-key="${key}"]`)
    const target = find(primary)
    ;(target && !target.disabled ? target : find(fallback))?.focus()
  }, [busy, sections])

  /** One change at a time. Returns the new project, or null when it was refused. */
  const run = useCallback(
    async (action: () => Promise<Project>): Promise<Project | null> => {
      if (busyRef.current) return null
      busyRef.current = true
      setBusy(true)
      setError(null)
      try {
        const next = await action()
        upsertProject(next)
        return next
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save the change')
        return null
      } finally {
        busyRef.current = false
        setBusy(false)
      }
    },
    [upsertProject],
  )

  async function move(section: ProjectSection, position: number, direction: 'up' | 'down') {
    pendingFocus.current = {
      primary: `section-${direction}-${section.id}`,
      fallback: `section-${direction === 'up' ? 'down' : 'up'}-${section.id}`,
    }
    const next = await run(() => updateSection(project.id, section.id, { position }))
    if (next) setAnnouncement(`Moved "${section.name}" to position ${position + 1} of ${next.sections.length}.`)
  }

  function openAdd() {
    setSectionModal((current) => ({ key: current.key + 1, open: true, mode: { kind: 'add' } }))
  }

  function openRename(section: ProjectSection) {
    setSectionModal((current) => ({
      key: current.key + 1,
      open: true,
      mode: { kind: 'rename', id: section.id, name: section.name },
    }))
  }

  function openDelete(section: ProjectSection) {
    setDeleteModal((current) => ({ key: (current?.key ?? 0) + 1, open: true, section }))
  }

  function focusAdd() {
    rootRef.current?.querySelector<HTMLButtonElement>('[data-focus-key="add-section"]')?.focus()
  }

  return (
    <div className="sections-page" ref={rootRef}>
      <PageHeader
        title={`${project.name} sections`}
        actions={
          <>
            <Link className="page-button page-button--secondary" to={`/p/${project.key}/board`}>
              <span className="page-button__text">Open board</span>
            </Link>
            {!archived && (
              <PageButton
                title="Add section"
                icon={<PlusIcon size={14} weight="bold" />}
                data-focus-key="add-section"
                disabled={busy}
                onClick={openAdd}
              />
            )}
          </>
        }
      />
      <p className="sections-page__intro">
        Work items without a parent sit in one section of each project they are in. New work items go to the first section.
      </p>
      {archived && (
        <p className="sections-page__archived" role="status">
          {project.name} is archived, so its sections can&apos;t be changed. Restore it first.
        </p>
      )}
      {error && (
        <p className="sections-page__error" role="alert">
          <span>{error}</span>
          <PageButton title="Dismiss" variant="tertiary" onClick={() => setError(null)} />
        </p>
      )}
      <ol className="sections-page__list" aria-label={`Sections of ${project.name}`}>
        {sections.map((section, index) => (
          <li key={section.id} className="sections-page__row">
            <span className="sections-page__name">{section.name}</span>
            {!archived && (
              <div className="sections-page__buttons">
                <PageButton
                  title="Rename"
                  variant="tertiary"
                  icon={<PencilSimpleIcon size={16} />}
                  aria-label={`Rename ${section.name}`}
                  disabled={busy}
                  onClick={() => openRename(section)}
                />
                <PageButton
                  title="Move up"
                  variant="tertiary"
                  icon={<ArrowUpIcon size={16} />}
                  aria-label={`Move ${section.name} up`}
                  data-focus-key={`section-up-${section.id}`}
                  disabled={busy || index === 0}
                  onClick={() => void move(section, index - 1, 'up')}
                />
                <PageButton
                  title="Move down"
                  variant="tertiary"
                  icon={<ArrowDownIcon size={16} />}
                  aria-label={`Move ${section.name} down`}
                  data-focus-key={`section-down-${section.id}`}
                  disabled={busy || index === sections.length - 1}
                  onClick={() => void move(section, index + 1, 'down')}
                />
                <span title={sections.length === 1 ? 'A project needs at least one section' : undefined}>
                  <PageButton
                    title="Delete"
                    variant="tertiary"
                    icon={<TrashIcon size={16} />}
                    aria-label={`Delete ${section.name}`}
                    disabled={busy || sections.length === 1}
                    onClick={() => openDelete(section)}
                  />
                </span>
              </div>
            )}
          </li>
        ))}
      </ol>
      <div className="visually-hidden" role="status">
        {announcement}
      </div>
      <SectionModal
        key={`section-${sectionModal.key}`}
        open={sectionModal.open}
        mode={sectionModal.mode}
        projectId={project.id}
        onClose={() => setSectionModal((current) => ({ ...current, open: false }))}
        onSaved={(saved, name) => {
          upsertProject(saved)
          setError(null)
          setAnnouncement(sectionModal.mode.kind === 'add' ? `Section "${name}" added.` : `Section renamed to "${name}".`)
          setSectionModal((current) => ({ ...current, open: false }))
        }}
      />
      {deleteModal && (
        <DeleteSectionModal
          key={`delete-${deleteModal.key}`}
          open={deleteModal.open}
          project={project}
          section={deleteModal.section}
          onClose={() => setDeleteModal((current) => (current ? { ...current, open: false } : current))}
          onDeleted={(saved, destination) => {
            upsertProject(saved)
            setError(null)
            setAnnouncement(`Section "${deleteModal.section.name}" deleted. Its work items moved to "${destination.name}".`)
            setDeleteModal((current) => (current ? { ...current, open: false } : current))
            // The deleted row is gone, so focus goes to "Add section".
            requestAnimationFrame(focusAdd)
          }}
        />
      )}
    </div>
  )
}
