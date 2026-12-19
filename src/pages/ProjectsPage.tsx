import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { PlusIcon } from '@phosphor-icons/react'
import PageButton from '../components/Buttons/PageButton'
import Modal from '../components/Modal/Modal'
import PageHeader from '../components/PageHeader/PageHeader'
import type { HierarchyScheme } from '../../shared/hierarchy.ts'
import type { Project } from '../../shared/project.ts'
import type { Workflow } from '../../shared/workflow.ts'
import { listSchemes } from '../features/hierarchy/api'
import { schemeById } from '../features/hierarchy/schemes'
import IssueTypeIcon from '../features/hierarchy/IssueTypeIcon'
import { archiveProject, restoreProject } from '../features/projects/api'
import ChangeSchemeModal from '../features/projects/ChangeSchemeModal'
import ChangeWorkflowModal from '../features/projects/ChangeWorkflowModal'
import ProjectModal from '../features/projects/ProjectModal'
import { useProjects } from '../features/projects/projectsContext'
import { listWorkflows } from '../features/workflows/api'
import { workflowById } from '../features/workflows/workflows'
import './ProjectsPage.scss'

type ModalMode = { kind: 'add' } | { kind: 'edit'; project: Project }

/** /projects: every project, with create, edit, archive and restore. */
export default function ProjectsPage() {
  const { projects, loading, error, reload, upsertProject } = useProjects()
  const [showArchived, setShowArchived] = useState(false)
  const [modal, setModal] = useState<{ mode: ModalMode; key: number; open: boolean } | null>(null)
  const [schemes, setSchemes] = useState<HierarchyScheme[] | null>(null)
  const [schemesLoading, setSchemesLoading] = useState(true)
  const [schemesError, setSchemesError] = useState<string | null>(null)
  const [workflows, setWorkflows] = useState<Workflow[] | null>(null)
  const [workflowsLoading, setWorkflowsLoading] = useState(true)
  const [workflowsError, setWorkflowsError] = useState<string | null>(null)
  const [workflowModal, setWorkflowModal] = useState<{ project: Project; key: number; open: boolean } | null>(null)
  const [schemeModal, setSchemeModal] = useState<{ project: Project; key: number; open: boolean } | null>(null)
  const [archiving, setArchiving] = useState<Project | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const busyRef = useRef(false)
  const counter = useRef(0)

  // The schemes only fill in a field and a dialog, so a failure leaves them null instead of blocking the page.
  const loadSchemes = useCallback(async () => {
    setSchemesLoading(true)
    setSchemesError(null)
    try {
      setSchemes(await listSchemes())
    } catch (err) {
      setSchemes(null)
      setSchemesError(err instanceof Error ? err.message : null)
    } finally {
      setSchemesLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void loadSchemes()
  }, [loadSchemes])

  // Loaded apart from the schemes, so one failing doesn't affect the other.
  const loadWorkflows = useCallback(async () => {
    setWorkflowsLoading(true)
    setWorkflowsError(null)
    try {
      setWorkflows(await listWorkflows())
    } catch (err) {
      setWorkflows(null)
      setWorkflowsError(err instanceof Error ? err.message : null)
    } finally {
      setWorkflowsLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void loadWorkflows()
  }, [loadWorkflows])

  const shown = showArchived ? projects : projects.filter((p) => p.archivedAt === null)

  function openModal(mode: ModalMode) {
    counter.current += 1
    setModal({ mode, key: counter.current, open: true })
  }

  function openSchemeModal(project: Project) {
    counter.current += 1
    setSchemeModal({ project, key: counter.current, open: true })
  }

  function openWorkflowModal(project: Project) {
    counter.current += 1
    setWorkflowModal({ project, key: counter.current, open: true })
  }

  function openArchive(project: Project) {
    setArchiving(project)
    setArchiveOpen(true)
  }

  async function run(action: () => Promise<Project>, done: (project: Project) => string) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setActionError(null)
    try {
      const project = await action()
      upsertProject(project)
      setAnnouncement(done(project))
      return true
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Something went wrong')
      return false
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  async function confirmArchive() {
    if (!archiving) return
    const ok = await run(() => archiveProject(archiving.id), (p) => `${p.name} archived.`)
    if (ok) setArchiveOpen(false)
  }

  return (
    <div className="projects-page">
      <PageHeader
        title="Projects"
        actions={
          <PageButton
            title="Create project"
            icon={<PlusIcon size={14} weight="bold" />}
            onClick={() => openModal({ kind: 'add' })}
          />
        }
      />
      <label className="projects-page__toggle">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived
      </label>
      {error && (
        <p className="projects-page__error" role="alert">
          <span>Could not load projects: {error}</span>
          <PageButton title="Try again" variant="secondary" onClick={() => void reload()} />
        </p>
      )}
      {actionError && (
        <p className="projects-page__error" role="alert">
          <span>{actionError}</span>
          <PageButton title="Dismiss" variant="tertiary" onClick={() => setActionError(null)} />
        </p>
      )}
      {loading ? (
        <p className="projects-page__status" role="status">Loading…</p>
      ) : shown.length === 0 && !error ? (
        <p className="projects-page__status">
          {projects.length === 0 ? 'No projects yet. Create one to get started.' : 'No active projects. Show archived to see the rest.'}
        </p>
      ) : (
        <table className="projects-page__table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Key</th>
              <th scope="col">Description</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((project) => {
              const archived = project.archivedAt !== null
              return (
                <tr key={project.id}>
                  <td>
                    <div className="projects-page__name">
                      <IssueTypeIcon icon={project.icon} color={project.color} />
                      <Link to={`/p/${project.key}/board`} title={project.name}>
                        {project.name}
                      </Link>
                      {archived && <span className="projects-page__badge">Archived</span>}
                    </div>
                  </td>
                  <td>{project.key}</td>
                  <td className="projects-page__description" title={project.description ?? undefined}>
                    {project.description}
                  </td>
                  <td className="projects-page__actions">
                    <Link
                      className="page-button page-button--tertiary"
                      to={`/p/${project.key}/sections`}
                      aria-label={`Sections of ${project.name}`}
                    >
                      <span className="page-button__text">Sections</span>
                    </Link>
                    {archived ? (
                      <PageButton
                        title="Restore"
                        variant="secondary"
                        aria-label={`Restore ${project.name}`}
                        disabled={busy}
                        onClick={() => void run(() => restoreProject(project.id), (p) => `${p.name} restored.`)}
                      />
                    ) : (
                      <>
                        <PageButton
                          title="Edit"
                          variant="secondary"
                          aria-label={`Edit ${project.name}`}
                          onClick={() => openModal({ kind: 'edit', project })}
                        />
                        <PageButton
                          title="Hierarchy"
                          variant="secondary"
                          aria-label={`Change the hierarchy scheme of ${project.name}`}
                          onClick={() => openSchemeModal(project)}
                        />
                        <PageButton
                          title="Workflow"
                          variant="secondary"
                          aria-label={`Change the workflow of ${project.name}`}
                          onClick={() => openWorkflowModal(project)}
                        />
                        <PageButton
                          title="Archive"
                          variant="tertiary"
                          aria-label={`Archive ${project.name}`}
                          onClick={() => openArchive(project)}
                        />
                      </>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <div className="visually-hidden" role="status">{announcement}</div>
      {modal && (
        <ProjectModal
          key={modal.key}
          open={modal.open}
          mode={modal.mode}
          schemes={schemes}
          schemesLoading={schemesLoading}
          workflows={workflows}
          workflowsLoading={workflowsLoading}
          onClose={() => setModal((current) => (current ? { ...current, open: false } : null))}
          onSaved={(project) => {
            upsertProject(project)
            setAnnouncement(modal.mode.kind === 'add' ? `${project.name} created.` : `${project.name} saved.`)
            setModal((current) => (current ? { ...current, open: false } : null))
          }}
        />
      )}
      {schemeModal && (
        <ChangeSchemeModal
          key={schemeModal.key}
          open={schemeModal.open}
          project={schemeModal.project}
          schemes={schemes}
          schemesLoading={schemesLoading}
          schemesError={schemesError}
          onRetrySchemes={() => void loadSchemes()}
          onClose={() => setSchemeModal((current) => (current ? { ...current, open: false } : null))}
          onSaved={(project) => {
            upsertProject(project)
            setAnnouncement(`${project.name} now uses ${schemeById(schemes, project.schemeId)?.name ?? 'the new scheme'}.`)
            setSchemeModal((current) => (current ? { ...current, open: false } : null))
            // Switching changes the schemes' "used by" counts.
            void listSchemes().then(setSchemes, () => undefined)
          }}
        />
      )}
      {workflowModal && (
        <ChangeWorkflowModal
          key={workflowModal.key}
          open={workflowModal.open}
          project={workflowModal.project}
          workflows={workflows}
          workflowsLoading={workflowsLoading}
          workflowsError={workflowsError}
          onRetryWorkflows={() => void loadWorkflows()}
          onClose={() => setWorkflowModal((current) => (current ? { ...current, open: false } : null))}
          onSaved={(project) => {
            upsertProject(project)
            setAnnouncement(`${project.name} now uses ${workflowById(workflows, project.workflowId)?.name ?? 'the new workflow'}.`)
            setWorkflowModal((current) => (current ? { ...current, open: false } : null))
            // Switching changes the workflows' "used by" counts.
            void listWorkflows().then(setWorkflows, () => undefined)
          }}
        />
      )}
      <Modal
        open={archiveOpen}
        onClose={() => !busy && setArchiveOpen(false)}
        title={archiving ? `Archive ${archiving.name}?` : 'Archive project'}
        footer={
          <>
            <PageButton title="Cancel" variant="tertiary" onClick={() => setArchiveOpen(false)} disabled={busy} />
            <PageButton
              title={busy ? 'Archiving…' : 'Archive'}
              variant="danger"
              onClick={() => void confirmArchive()}
              disabled={busy}
            />
          </>
        }
      >
        <p>
          {archiving?.name} will leave the side navigation and become read-only. Nothing is deleted, and you can restore it
          at any time.
        </p>
      </Modal>
    </div>
  )
}
