import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDownIcon, ArrowUpIcon, PencilSimpleIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react'
import { Link } from 'react-router'
import PageButton from '../../components/Buttons/PageButton'
import PageHeader from '../../components/PageHeader/PageHeader'
import type { HierarchyConflicts } from '../../../shared/hierarchy.ts'
import { STATUS_CATEGORY_LABELS, type Workflow, type WorkflowStatus } from '../../../shared/workflow.ts'
import { ApiError } from '../../lib/api'
import ConflictAlert from '../hierarchy/ConflictAlert'
import { getWorkflow, updateStatus } from './api'
import DeleteStatusModal from './DeleteStatusModal'
import StatusBadge from './StatusBadge'
import StatusModal from './StatusModal'
import TransitionsModal from './TransitionsModal'
import './WorkflowEditor.scss'

type StatusModalState = { key: number; open: boolean; mode: React.ComponentProps<typeof StatusModal>['mode'] }
type DeleteState = { key: number; open: boolean; status: WorkflowStatus }
type TransitionsState = { key: number; open: boolean }

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** What the Transitions section says about the rule. */
function transitionsSummary(workflow: Workflow): string {
  if (!workflow.enforceTransitions) return 'Items can move from any status to any other.'
  const total = workflow.statuses.length * (workflow.statuses.length - 1)
  return `Only the ticked transitions are allowed: ${workflow.transitions.length} of ${total}.`
}

/** The settings page of one workflow: edit its statuses and their order. */
export default function WorkflowEditor({ workflowId }: { workflowId: string }) {
  const [workflow, setWorkflow] = useState<Workflow | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState<{ message: string; conflicts?: HierarchyConflicts } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [statusModal, setStatusModal] = useState<StatusModalState | null>(null)
  const [deleteModal, setDeleteModal] = useState<DeleteState | null>(null)
  const [transitionsModal, setTransitionsModal] = useState<TransitionsState | null>(null)

  const rootRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  // Which button to focus once the page settles after a move (see the effect below).
  const pendingFocus = useRef<{ primary: string; fallback: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      setWorkflow(await getWorkflow(workflowId))
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load the workflow')
    } finally {
      setLoading(false)
    }
  }, [workflowId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load()
  }, [load])

  // A moved status's buttons are disabled while saving and may be re-created, so put focus back on the
  // same button (or on its opposite when that one is now disabled at the end of the list).
  useEffect(() => {
    if (busy || !pendingFocus.current) return
    const { primary, fallback } = pendingFocus.current
    pendingFocus.current = null
    const find = (key: string) => rootRef.current?.querySelector<HTMLButtonElement>(`[data-focus-key="${key}"]`)
    const target = find(primary)
    ;(target && !target.disabled ? target : find(fallback))?.focus()
  }, [busy, workflow])

  function showRefusal(err: unknown, fallback: string) {
    if (err instanceof ApiError) setConflict({ message: err.message, conflicts: err.conflicts })
    else setConflict({ message: err instanceof Error ? err.message : fallback })
  }

  /** Runs one change at a time. Returns the new workflow, or null if it was refused. */
  async function run(action: () => Promise<Workflow>): Promise<Workflow | null> {
    if (busyRef.current) return null
    busyRef.current = true
    setBusy(true)
    setConflict(null)
    try {
      const next = await action()
      setWorkflow(next)
      return next
    } catch (err) {
      showRefusal(err, 'Could not save the change')
      return null
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  async function moveStatus(status: WorkflowStatus, position: number, focus: 'up' | 'down') {
    pendingFocus.current = {
      primary: `status-${focus}-${status.id}`,
      fallback: `status-${focus === 'up' ? 'down' : 'up'}-${status.id}`,
    }
    const next = await run(() => updateStatus(workflowId, status.id, { position }))
    const moved = next?.statuses.find((s) => s.id === status.id)
    if (next && moved) setAnnouncement(`Moved "${moved.name}" to position ${moved.position + 1} of ${next.statuses.length}.`)
  }

  function openAdd() {
    setStatusModal((current) => ({ key: (current?.key ?? 0) + 1, open: true, mode: { kind: 'add' } }))
  }

  function openEdit(status: WorkflowStatus) {
    setStatusModal((current) => ({ key: (current?.key ?? 0) + 1, open: true, mode: { kind: 'edit', status } }))
  }

  function openDelete(status: WorkflowStatus) {
    setDeleteModal((current) => ({ key: (current?.key ?? 0) + 1, open: true, status }))
  }

  function openTransitions() {
    setTransitionsModal((current) => ({ key: (current?.key ?? 0) + 1, open: true }))
  }

  function onTransitionsSaved(next: Workflow) {
    setWorkflow(next)
    setConflict(null)
    setTransitionsModal((current) => (current ? { ...current, open: false } : current))
    setAnnouncement('Saved the transitions.')
  }

  function onTransitionsRefused(err: ApiError) {
    setTransitionsModal((current) => (current ? { ...current, open: false } : current))
    showRefusal(err, 'Could not save the transitions')
    // A status was changed since the page loaded: show the current statuses and moves.
    void getWorkflow(workflowId).then(setWorkflow, () => {})
  }

  function onStatusSaved(next: Workflow, adding: boolean, name: string) {
    setWorkflow(next)
    setConflict(null)
    setStatusModal((current) => (current ? { ...current, open: false } : current))
    setAnnouncement(adding ? `Added the status "${name}".` : `Saved the status "${name}".`)
  }

  function onDeleted(next: Workflow, name: string) {
    setWorkflow(next)
    setConflict(null)
    setDeleteModal((current) => (current ? { ...current, open: false } : current))
    setAnnouncement(`Deleted the status "${name}".`)
  }

  function onDeleteRefused(err: ApiError) {
    setDeleteModal((current) => (current ? { ...current, open: false } : current))
    showRefusal(err, 'Could not delete the status')
    // Someone started using the status since the page loaded: show the current counts.
    void getWorkflow(workflowId).then(setWorkflow, () => {})
  }

  const statuses = workflow?.statuses ?? []
  // Statuses no transition leads to or from, named on the page while the rule is on.
  const isolated = workflow?.enforceTransitions
    ? workflow.statuses
        .filter((status) => !workflow.transitions.some((pair) => pair.fromId === status.id || pair.toId === status.id))
        .map((status) => status.name)
    : []
  return (
    <div className="workflow-editor" ref={rootRef}>
      <PageHeader
        title={workflow?.name ?? 'Workflow'}
        actions={
          <Link className="page-button page-button--tertiary" to="/settings/workflows">
            <span className="page-button__text">All workflows</span>
          </Link>
        }
      />
      <p className="workflow-editor__intro">
        {workflow
          ? `Used by ${plural(workflow.projectCount, 'project')}. Changes here apply to all of them.`
          : 'Statuses of a workflow, in the order of the board columns.'}
      </p>

      {conflict && (
        <ConflictAlert message={conflict.message} conflicts={conflict.conflicts} onDismiss={() => setConflict(null)} />
      )}

      {loading && !workflow && <p className="workflow-editor__status" role="status">Loading…</p>}
      {loadError && !loading && (
        <div className="workflow-editor__load-error" role="alert">
          <p>{loadError}</p>
          <PageButton title="Try again" variant="secondary" onClick={() => void load()} />
        </div>
      )}

      {workflow && (
        <>
          <ol className="workflow-editor__statuses" aria-label="Statuses">
            {statuses.map((status, index) => (
              <li key={status.id} className="workflow-status">
                <StatusBadge name={status.name} color={status.color} />
                <span className="workflow-status__category">{STATUS_CATEGORY_LABELS[status.category]}</span>
                <span className="workflow-status__count">{plural(status.issueCount, 'work item')}</span>
                <div className="workflow-editor__buttons">
                  <PageButton
                    variant="tertiary"
                    icon={<ArrowUpIcon size={16} />}
                    aria-label={`Move ${status.name} up`}
                    data-focus-key={`status-up-${status.id}`}
                    disabled={busy || index === 0}
                    onClick={() => void moveStatus(status, index - 1, 'up')}
                  />
                  <PageButton
                    variant="tertiary"
                    icon={<ArrowDownIcon size={16} />}
                    aria-label={`Move ${status.name} down`}
                    data-focus-key={`status-down-${status.id}`}
                    disabled={busy || index === statuses.length - 1}
                    onClick={() => void moveStatus(status, index + 1, 'down')}
                  />
                  <PageButton
                    variant="tertiary"
                    icon={<PencilSimpleIcon size={16} />}
                    aria-label={`Edit ${status.name}`}
                    disabled={busy}
                    onClick={() => openEdit(status)}
                  />
                  <PageButton
                    variant="tertiary"
                    icon={<TrashIcon size={16} />}
                    aria-label={`Delete ${status.name}`}
                    disabled={busy}
                    onClick={() => openDelete(status)}
                  />
                </div>
              </li>
            ))}
          </ol>
          <PageButton
            className="workflow-editor__add"
            variant="secondary"
            icon={<PlusIcon size={12} weight="bold" />}
            title="Add status"
            disabled={busy}
            onClick={openAdd}
          />

          <section className="workflow-editor__transitions" aria-labelledby="workflow-transitions-heading">
            <h2 id="workflow-transitions-heading" className="workflow-editor__heading">Transitions</h2>
            <p>{transitionsSummary(workflow)}</p>
            {isolated.length > 0 && (
              <p>Items can&apos;t move to or from {isolated.join(', ')} until you allow a transition.</p>
            )}
            <PageButton
              variant="secondary"
              icon={<PencilSimpleIcon size={14} />}
              title="Edit transitions"
              disabled={busy}
              onClick={openTransitions}
            />
          </section>
        </>
      )}

      {/* Screen readers announce each change here. */}
      <div className="workflow-editor__live" aria-live="polite">{announcement}</div>

      {statusModal && workflow && (
        <StatusModal
          key={`status-${statusModal.key}`}
          workflowId={workflowId}
          open={statusModal.open}
          mode={statusModal.mode}
          onClose={() => setStatusModal((current) => (current ? { ...current, open: false } : current))}
          onSaved={(next) => {
            const mode = statusModal.mode
            const name =
              mode.kind === 'edit'
                ? (next.statuses.find((s) => s.id === mode.status.id)?.name ?? mode.status.name)
                : (next.statuses.find((s) => !workflow.statuses.some((old) => old.id === s.id))?.name ?? '')
            onStatusSaved(next, mode.kind === 'add', name)
          }}
        />
      )}
      {transitionsModal && workflow && (
        <TransitionsModal
          key={`transitions-${transitionsModal.key}`}
          open={transitionsModal.open}
          workflow={workflow}
          onClose={() => setTransitionsModal((current) => (current ? { ...current, open: false } : current))}
          onSaved={onTransitionsSaved}
          onRefused={onTransitionsRefused}
        />
      )}
      {deleteModal && workflow && (
        <DeleteStatusModal
          key={`delete-${deleteModal.key}`}
          open={deleteModal.open}
          workflow={workflow}
          status={deleteModal.status}
          onClose={() => setDeleteModal((current) => (current ? { ...current, open: false } : current))}
          onDeleted={(next) => onDeleted(next, deleteModal.status.name)}
          onRefused={onDeleteRefused}
        />
      )}
    </div>
  )
}
