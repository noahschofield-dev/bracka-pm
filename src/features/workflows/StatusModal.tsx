import { useEffect, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import {
  STATUS_CATEGORIES,
  STATUS_CATEGORY_LABELS,
  WORKFLOW_NAME_MAX,
  type StatusCategory,
  type Workflow,
  type WorkflowStatus,
} from '../../../shared/workflow.ts'
import ColorField from '../hierarchy/ColorField'
import { createStatus, updateStatus } from './api'
import './WorkflowEditor.scss'

interface StatusModalProps {
  open: boolean
  onClose: () => void
  workflowId: string
  /** Add a status, or edit an existing one. */
  mode: { kind: 'add' } | { kind: 'edit'; status: WorkflowStatus }
  onSaved: (workflow: Workflow) => void
}

const FORM_ID = 'status-form'
const plural = (n: number) => `${n} work item${n === 1 ? '' : 's'}`

/** The warning for a category change on a status in use, or null when nothing is lost or gained. */
function categoryWarning(from: StatusCategory, to: StatusCategory, count: number): string | null {
  if (count === 0 || from === to) return null
  if (from === 'done') return `${plural(count)} will lose ${count === 1 ? 'its' : 'their'} completed date.`
  if (to === 'done') return `${plural(count)} will be marked as completed now.`
  return null
}

/** Dialog to add or edit a status. Remount it (change its `key`) to reset the form. */
export default function StatusModal({ open, onClose, workflowId, mode, onSaved }: StatusModalProps) {
  const original = mode.kind === 'edit' ? mode.status : null
  const nameRef = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const [name, setName] = useState(original?.name ?? '')
  const [category, setCategory] = useState<StatusCategory>(original?.category ?? 'todo')
  const [color, setColor] = useState(original?.color ?? '#475569')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) nameRef.current?.focus()
  }, [open])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setError(null)
    setSaving(true)
    try {
      if (original) {
        // Send only what changed.
        const changes: Parameters<typeof updateStatus>[2] = {}
        if (name !== original.name) changes.name = name
        if (category !== original.category) changes.category = category
        if (color !== original.color) changes.color = color
        if (Object.keys(changes).length === 0) {
          onClose()
          return
        }
        onSaved(await updateStatus(workflowId, original.id, changes))
      } else {
        onSaved(await createStatus(workflowId, { name, category, color }))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the status')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const adding = mode.kind === 'add'
  const warning = original ? categoryWarning(original.category, category, original.issueCount) : null
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={adding ? 'Add status' : 'Edit status'}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Saving…' : adding ? 'Add status' : 'Save'}
            type="submit"
            form={FORM_ID}
            disabled={saving}
          />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="issue-type-form">
        <FormField label="Name" htmlFor="status-name" error={error}>
          <input
            ref={nameRef}
            id="status-name"
            className="form-control"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={WORKFLOW_NAME_MAX}
            required
          />
        </FormField>
        <FormField label="Category" htmlFor="status-category">
          <select
            id="status-category"
            className="form-control"
            value={category}
            onChange={(e) => setCategory(e.target.value as StatusCategory)}
          >
            {STATUS_CATEGORIES.map((value) => (
              <option key={value} value={value}>{STATUS_CATEGORY_LABELS[value]}</option>
            ))}
          </select>
        </FormField>
        {warning && (
          <p className="status-form__warning" role="status">{warning}</p>
        )}
        <ColorField name="status" color={color} onColorChange={setColor} />
      </form>
    </Modal>
  )
}
