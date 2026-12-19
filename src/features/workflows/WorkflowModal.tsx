import { useEffect, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import { WORKFLOW_NAME_MAX, type Workflow } from '../../../shared/workflow.ts'
import { createWorkflow, renameWorkflow } from './api'

interface WorkflowModalProps {
  open: boolean
  onClose: () => void
  /** Create a workflow (starting from a copy or the basic statuses), or rename one. */
  mode: { kind: 'create'; workflows: Workflow[] } | { kind: 'rename'; workflow: Workflow }
  onSaved: (workflow: Workflow) => void
}

const FORM_ID = 'workflow-form'
const BASIC = 'basic'

/** Dialog to create, copy or rename a workflow. Remount it (change its `key`) to reset the form. */
export default function WorkflowModal({ open, onClose, mode, onSaved }: WorkflowModalProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const [name, setName] = useState(mode.kind === 'rename' ? mode.workflow.name : '')
  const [source, setSource] = useState(
    mode.kind === 'create' ? (mode.workflows.find((w) => w.isDefault) ?? mode.workflows[0])?.id ?? BASIC : BASIC,
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setError(null)
    setSaving(true)
    try {
      onSaved(
        mode.kind === 'rename'
          ? await renameWorkflow(mode.workflow.id, name)
          : await createWorkflow({ name, ...(source !== BASIC ? { copyFromId: source } : {}) }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the workflow')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const creating = mode.kind === 'create'
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={creating ? 'Create workflow' : 'Rename workflow'}
      width={420}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Saving…' : creating ? 'Create workflow' : 'Save'}
            type="submit"
            form={FORM_ID}
            disabled={saving}
          />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="scheme-form">
        <FormField label="Name" htmlFor="workflow-name" error={error}>
          <input
            ref={inputRef}
            id="workflow-name"
            className="form-control"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={WORKFLOW_NAME_MAX}
            required
          />
        </FormField>
        {mode.kind === 'create' && (
          <FormField label="Start from" htmlFor="workflow-source">
            <select id="workflow-source" className="form-control" value={source} onChange={(e) => setSource(e.target.value)}>
              {mode.workflows.map((workflow) => (
                <option key={workflow.id} value={workflow.id}>Copy of {workflow.name}</option>
              ))}
              <option value={BASIC}>Basic (To do, In progress, Done)</option>
            </select>
          </FormField>
        )}
      </form>
    </Modal>
  )
}
