import { useEffect, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import { ISSUE_STATUS_LABELS, ISSUE_STATUSES, type Issue, type IssueStatus } from '../../../shared/issue.ts'
import { createIssue } from './api'
import './CreateIssueModal.scss'

interface CreateIssueModalProps {
  open: boolean
  onClose: () => void
  onCreated: (issue: Issue) => void
}

const FORM_ID = 'create-issue-form'

/** Centered dialog with the form for creating an issue. Remount it (change its `key`) to clear the form. */
export default function CreateIssueModal({ open, onClose, onCreated }: CreateIssueModalProps) {
  const titleRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<IssueStatus>('todo')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Put the cursor in the title when the dialog opens.
  useEffect(() => {
    if (open) titleRef.current?.focus()
  }, [open])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSaving(true)
    try {
      onCreated(await createIssue({ title, description, status }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the issue')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create issue"
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton title={saving ? 'Creating…' : 'Create issue'} type="submit" form={FORM_ID} disabled={saving} />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="create-issue-form">
        <FormField label="Title" htmlFor="issue-title">
          <input
            ref={titleRef}
            id="issue-title"
            className="form-control"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            required
            placeholder="What needs to be done?"
          />
        </FormField>
        <FormField label="Description" htmlFor="issue-description">
          <textarea
            id="issue-description"
            className="form-control"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={5000}
            placeholder="Optional details"
          />
        </FormField>
        <FormField label="Status" htmlFor="issue-status" error={error}>
          <select
            id="issue-status"
            className="form-control"
            value={status}
            onChange={(e) => setStatus(e.target.value as IssueStatus)}
          >
            {ISSUE_STATUSES.map((value) => (
              <option key={value} value={value}>{ISSUE_STATUS_LABELS[value]}</option>
            ))}
          </select>
        </FormField>
      </form>
    </Modal>
  )
}
