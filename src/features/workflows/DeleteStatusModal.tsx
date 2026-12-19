import { useEffect, useRef, useState } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import { ApiError } from '../../lib/api'
import { STATUS_CATEGORIES, STATUS_CATEGORY_LABELS, type Workflow, type WorkflowStatus } from '../../../shared/workflow.ts'
import { deleteStatus } from './api'

interface DeleteStatusModalProps {
  open: boolean
  onClose: () => void
  workflow: Workflow
  status: WorkflowStatus
  onDeleted: (workflow: Workflow) => void
  /** Called when the server refuses with a list of issues (someone started using the status). */
  onRefused: (error: ApiError) => void
}

const plural = (n: number) => `${n} work item${n === 1 ? '' : 's'}`

/** The status that should be preselected: another one of the same category, if there is one. */
function suggestedReplacement(workflow: Workflow, status: WorkflowStatus): string {
  return workflow.statuses.find((other) => other.id !== status.id && other.category === status.category)?.id ?? ''
}

/** Confirms deleting a status. When items use it, asks which status they move to. Remount it (change its `key`) to reset. */
export default function DeleteStatusModal({ open, onClose, workflow, status, onDeleted, onRefused }: DeleteStatusModalProps) {
  const selectRef = useRef<HTMLSelectElement>(null)
  const submitting = useRef(false)
  const [replaceWith, setReplaceWith] = useState(() => suggestedReplacement(workflow, status))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const inUse = status.issueCount > 0

  useEffect(() => {
    if (open && inUse) selectRef.current?.focus()
  }, [open, inUse])

  async function submit() {
    if (submitting.current) return
    submitting.current = true
    setError(null)
    setSaving(true)
    try {
      onDeleted(await deleteStatus(workflow.id, status.id, inUse ? replaceWith : undefined))
    } catch (err) {
      if (err instanceof ApiError && err.conflicts) {
        onRefused(err)
        return
      }
      setError(err instanceof Error ? err.message : 'Could not delete the status')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Delete status"
      width={420}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Deleting…' : 'Delete'}
            variant="danger"
            onClick={() => void submit()}
            disabled={saving || (inUse && !replaceWith)}
          />
        </>
      }
    >
      {inUse ? (
        <>
          <p>{`${plural(status.issueCount)} use${status.issueCount === 1 ? 's' : ''} this status. Choose the status they move to.`}</p>
          <FormField label="Replace with" htmlFor="status-replacement" error={error}>
            <select
              ref={selectRef}
              id="status-replacement"
              className="form-control"
              value={replaceWith}
              required
              onChange={(e) => setReplaceWith(e.target.value)}
            >
              <option value="">Choose a status</option>
              {STATUS_CATEGORIES.map((category) => {
                const options = workflow.statuses.filter((other) => other.id !== status.id && other.category === category)
                if (options.length === 0) return null
                return (
                  <optgroup key={category} label={STATUS_CATEGORY_LABELS[category]}>
                    {options.map((option) => (
                      <option key={option.id} value={option.id}>{option.name}</option>
                    ))}
                  </optgroup>
                )
              })}
            </select>
          </FormField>
        </>
      ) : (
        <>
          <p>{`Delete the "${status.name}" status?`}</p>
          {error && <p className="form-field__error" role="alert">{error}</p>}
        </>
      )}
    </Modal>
  )
}
