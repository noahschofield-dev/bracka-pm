import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { PlusIcon } from '@phosphor-icons/react'
import PageButton from '../components/Buttons/PageButton'
import Modal from '../components/Modal/Modal'
import PageHeader from '../components/PageHeader/PageHeader'
import type { Workflow } from '../../shared/workflow.ts'
import { deleteWorkflow, listWorkflows } from '../features/workflows/api'
import StatusBadge from '../features/workflows/StatusBadge'
import WorkflowModal from '../features/workflows/WorkflowModal'
import './WorkflowsPage.scss'

type ModalState = {
  key: number
  open: boolean
  mode: React.ComponentProps<typeof WorkflowModal>['mode']
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** /settings/workflows: every workflow, with create, copy, rename and delete. */
export default function WorkflowsPage() {
  const [workflows, setWorkflows] = useState<Workflow[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [modal, setModal] = useState<ModalState | null>(null)
  const [deleting, setDeleting] = useState<Workflow | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const counter = useRef(0)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      setWorkflows(await listWorkflows())
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load the workflows')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load()
  }, [load])

  function openModal(mode: ModalState['mode']) {
    counter.current += 1
    setModal({ mode, key: counter.current, open: true })
  }

  function closeModal() {
    setModal((current) => (current ? { ...current, open: false } : null))
  }

  async function onSaved(saved: Workflow, creating: boolean) {
    closeModal()
    setActionError(null)
    setAnnouncement(creating ? `${saved.name} created.` : `${saved.name} renamed.`)
    // The list order and counts depend on the server, so reload rather than patching in place.
    try {
      setWorkflows(await listWorkflows())
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not reload the workflows')
    }
  }

  function askDelete(workflow: Workflow) {
    setDeleting(workflow)
    setDeleteOpen(true)
  }

  async function confirmDelete() {
    if (!deleting || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setActionError(null)
    try {
      await deleteWorkflow(deleting.id)
      setWorkflows((current) => current?.filter((workflow) => workflow.id !== deleting.id) ?? current)
      setAnnouncement(`${deleting.name} deleted.`)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not delete the workflow')
    } finally {
      busyRef.current = false
      setBusy(false)
      setDeleteOpen(false)
    }
  }

  return (
    <div className="workflows-page">
      <PageHeader
        title="Workflows"
        actions={
          <PageButton
            title="Create workflow"
            icon={<PlusIcon size={14} weight="bold" />}
            disabled={!workflows}
            onClick={() => workflows && openModal({ kind: 'create', workflows })}
          />
        }
      />
      <p className="workflows-page__intro">
        A workflow defines the statuses that a project's work items move through. Several projects can share one workflow,
        and changes to a workflow apply to all of them.
      </p>
      {loadError && !loading && (
        <p className="workflows-page__error" role="alert">
          <span>Could not load the workflows: {loadError}</span>
          <PageButton title="Try again" variant="secondary" onClick={() => void load()} />
        </p>
      )}
      {actionError && (
        <p className="workflows-page__error" role="alert">
          <span>{actionError}</span>
          <PageButton title="Dismiss" variant="tertiary" onClick={() => setActionError(null)} />
        </p>
      )}
      {loading && !workflows ? (
        <p className="workflows-page__status" role="status">Loading…</p>
      ) : (
        workflows && (
          <table className="workflows-page__table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Statuses</th>
                <th scope="col">Used by</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {workflows.map((workflow) => (
                <tr key={workflow.id}>
                  <td className="workflows-page__name">
                    <Link to={`/settings/workflows/${workflow.id}`}>{workflow.name}</Link>
                    {workflow.isDefault && <span className="workflows-page__badge">Default</span>}
                  </td>
                  <td>
                    <ul className="workflows-page__statuses" aria-label={`Statuses of ${workflow.name}`}>
                      {workflow.statuses.map((status) => (
                        <li key={status.id}>
                          <StatusBadge name={status.name} color={status.color} />
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td>{plural(workflow.projectCount, 'project')}</td>
                  <td>
                    <div className="workflows-page__actions">
                      <PageButton
                        title="Rename"
                        variant="secondary"
                        aria-label={`Rename ${workflow.name}`}
                        onClick={() => openModal({ kind: 'rename', workflow })}
                      />
                      {!workflow.isDefault && (
                        <PageButton
                          title="Delete"
                          variant="tertiary"
                          aria-label={`Delete ${workflow.name}`}
                          onClick={() => askDelete(workflow)}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}
      <div className="visually-hidden" role="status">{announcement}</div>
      {modal && (
        <WorkflowModal
          key={modal.key}
          open={modal.open}
          mode={modal.mode}
          onClose={closeModal}
          onSaved={(saved) => void onSaved(saved, modal.mode.kind === 'create')}
        />
      )}
      <Modal
        open={deleteOpen}
        onClose={() => !busy && setDeleteOpen(false)}
        title={deleting ? `Delete "${deleting.name}"?` : 'Delete workflow'}
        width={420}
        footer={
          <>
            <PageButton title="Cancel" variant="tertiary" onClick={() => setDeleteOpen(false)} disabled={busy} />
            <PageButton
              title={busy ? 'Deleting…' : 'Delete'}
              variant="danger"
              onClick={() => void confirmDelete()}
              disabled={busy}
            />
          </>
        }
      >
        {deleting && deleting.projectCount > 0 ? (
          <p>
            {`It is used by ${plural(deleting.projectCount, 'project')}, so it can't be deleted yet. Switch those projects to another workflow first.`}
          </p>
        ) : (
          <p>Its statuses are deleted. No work items are affected, because no project uses this workflow.</p>
        )}
      </Modal>
    </div>
  )
}
