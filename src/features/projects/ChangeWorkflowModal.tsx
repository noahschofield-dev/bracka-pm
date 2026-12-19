import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import type { HierarchyConflicts } from '../../../shared/hierarchy.ts'
import type { Project } from '../../../shared/project.ts'
import { suggestStatusMap, type StatusMap, type StatusUsage, type Workflow } from '../../../shared/workflow.ts'
import { ApiError } from '../../lib/api'
import ConflictAlert from '../hierarchy/ConflictAlert'
import StatusMappingFields from '../workflows/StatusMappingFields'
import { workflowById } from '../workflows/workflows'
import { getStatusUsage, switchWorkflow } from './api'
import './ProjectModal.scss'

interface ChangeWorkflowModalProps {
  open: boolean
  onClose: () => void
  project: Project
  workflows: Workflow[] | null
  /** True while the workflows are still loading. */
  workflowsLoading?: boolean
  /** Why the workflows couldn't be loaded, if they couldn't. */
  workflowsError?: string | null
  /** Loads the workflows again. */
  onRetryWorkflows?: () => void
  onSaved: (project: Project) => void
}

const FORM_ID = 'change-workflow-form'

/**
 * Dialog to switch a project to another workflow. Every status the project's items use is mapped
 * to a status of the new workflow. Remount it (change its `key`) to reset the form.
 */
export default function ChangeWorkflowModal({
  open,
  onClose,
  project,
  workflows,
  workflowsLoading = false,
  workflowsError = null,
  onRetryWorkflows,
  onSaved,
}: ChangeWorkflowModalProps) {
  const submitting = useRef(false)
  const selectRef = useRef<HTMLSelectElement>(null)
  const [workflowId, setWorkflowId] = useState(project.workflowId)
  const [usage, setUsage] = useState<StatusUsage[] | null>(null)
  const [usageError, setUsageError] = useState<string | null>(null)
  const [statusMap, setStatusMap] = useState<StatusMap>({})
  const [conflict, setConflict] = useState<{ message: string; conflicts?: HierarchyConflicts } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const target = workflowById(workflows, workflowId)
  const changed = workflowId !== project.workflowId
  // Statuses with the same name and category are preselected, also once the usage arrives after the
  // workflow was picked. Choices the user made win over the suggestion.
  const suggested = useMemo(
    () => (target && changed && usage ? suggestStatusMap(usage, target) : {}),
    [target, changed, usage],
  )
  const mapping = useMemo(() => ({ ...suggested, ...statusMap }), [suggested, statusMap])

  const loadUsage = useCallback(async () => {
    setUsageError(null)
    try {
      setUsage(await getStatusUsage(project.id))
    } catch (err) {
      setUsageError(err instanceof Error ? err.message : 'Could not load the statuses in use')
    }
  }, [project.id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void loadUsage()
  }, [loadUsage])

  useEffect(() => {
    if (open) selectRef.current?.focus()
  }, [open])

  function chooseWorkflow(id: string) {
    setWorkflowId(id)
    setConflict(null)
    setError(null)
    setStatusMap({})
  }

  const showMapping = changed && !!target && !!usage && usage.length > 0
  const allMapped = !showMapping || usage!.every((status) => mapping[status.statusId])
  const canSubmit = changed && !!target && usage !== null && allMapped && !saving

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting.current || !canSubmit) return
    submitting.current = true
    setError(null)
    setConflict(null)
    setSaving(true)
    try {
      const body = showMapping
        ? { workflowId, statusMap: Object.fromEntries(usage!.map((status) => [status.statusId, mapping[status.statusId]])) }
        : { workflowId }
      onSaved(await switchWorkflow(project.id, body))
    } catch (err) {
      if (err instanceof ApiError && err.conflicts) {
        setConflict({ message: err.message, conflicts: err.conflicts })
      } else if (err instanceof ApiError && err.field === 'statusMap') {
        // Someone added an item with another status since the dialog opened: show it, so it can be mapped.
        setError(err.message)
        try {
          setUsage(await getStatusUsage(project.id))
        } catch {
          // The message above stays; "Change workflow" will try again.
        }
      } else {
        setError(err instanceof Error ? err.message : 'Could not change the workflow')
      }
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Workflow of ${project.name}`}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Changing…' : 'Change workflow'}
            type="submit"
            form={FORM_ID}
            disabled={!canSubmit}
          />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="project-form">
        {conflict && (
          <ConflictAlert message={conflict.message} conflicts={conflict.conflicts} onDismiss={() => setConflict(null)} />
        )}
        {usageError && (
          <p className="project-form__error" role="alert">
            {usageError}{' '}
            <PageButton title="Try again" variant="secondary" onClick={() => void loadUsage()} />
          </p>
        )}
        {!workflows ? (
          workflowsLoading ? (
            <p className="project-form__hint" role="status">Loading the workflows…</p>
          ) : (
            <p className="project-form__error" role="alert">
              {workflowsError ?? "The workflows couldn't be loaded."}{' '}
              {onRetryWorkflows && <PageButton title="Try again" variant="secondary" onClick={onRetryWorkflows} />}
            </p>
          )
        ) : (
          <FormField label="Workflow" htmlFor="change-workflow-select" error={error}>
            <select
              ref={selectRef}
              id="change-workflow-select"
              className="form-control"
              value={workflowId}
              disabled={saving}
              onChange={(e) => chooseWorkflow(e.target.value)}
            >
              {workflows.map((workflow) => (
                <option key={workflow.id} value={workflow.id}>
                  {workflow.name}
                  {workflow.id === project.workflowId ? ' (current)' : ''}
                </option>
              ))}
            </select>
          </FormField>
        )}
        {showMapping && target && usage && (
          <>
            <p className="project-form__hint">
              Choose a status in {target.name} for each status this project uses. Completed dates follow the new category.
            </p>
            <StatusMappingFields used={usage} target={target} value={mapping} onChange={setStatusMap} disabled={saving} />
          </>
        )}
      </form>
    </Modal>
  )
}
