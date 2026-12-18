import { useMemo, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import {
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABELS,
  type BulkIssueUpdate,
  type Issue,
  type IssuePriority,
  type IssueStatus,
} from '../../../shared/issue.ts'
import type { UserSummary } from '../../../shared/user.ts'
import { ApiError } from '../../lib/api'
import { LabelsInput, OptionSelect, UserPicker } from '../issues/fields'
import PriorityIcon from '../issues/PriorityIcon'
import { mergeLabels } from '../issues/useIssueLookups'

interface BulkEditModalProps {
  open: boolean
  ids: string[]
  issues: Issue[]
  /** Null when the people couldn't be loaded. */
  users: UserSummary[] | null
  labels: string[]
  onClose: () => void
  /** Rejects with the server's error, which is shown in the dialog. */
  onApply: (input: BulkIssueUpdate) => Promise<void>
}

const FORM_ID = 'bulk-edit-form'
const STATUS_OPTIONS = ISSUE_STATUSES.map((value) => ({ value, label: ISSUE_STATUS_LABELS[value] }))
const PRIORITY_OPTIONS = ISSUE_PRIORITIES.map((value) => ({
  value,
  label: ISSUE_PRIORITY_LABELS[value],
  icon: <PriorityIcon priority={value} />,
}))
const CONFLICT_ERROR = "A label can't be added and removed at once"
/** The fields the dialog can show an error under. */
const FIELD_ERRORS = ['assigneeId', 'status', 'priority', 'addLabels', 'removeLabels']

interface Form {
  changeStatus: boolean
  status: IssueStatus
  changeAssignee: boolean
  assigneeId: string | null
  changePriority: boolean
  priority: IssuePriority
  addLabels: string[]
  removeLabels: string[]
}

const INITIAL: Form = {
  changeStatus: false,
  status: 'todo',
  changeAssignee: false,
  assigneeId: null,
  changePriority: false,
  priority: 'medium',
  addLabels: [],
  removeLabels: [],
}

/** Change status, assignee, priority and labels on every selected issue in one request. */
export default function BulkEditModal({ open, ids, issues, users, labels, onClose, onApply }: BulkEditModalProps) {
  const [form, setForm] = useState<Form>(INITIAL)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Every time the dialog opens it starts empty.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setForm(INITIAL)
      setErrors({})
      setFormError(null)
      setSaving(false)
    }
  }

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }))
  const count = ids.length
  const noun = `issue${count === 1 ? '' : 's'}`
  // Suggest removing the labels the selected issues actually have.
  const selectedLabels = useMemo(() => {
    const wanted = new Set(ids)
    return mergeLabels([], issues.filter((i) => wanted.has(i.id)).flatMap((i) => i.labels))
  }, [ids, issues])

  const hasChange =
    form.changeStatus || form.changeAssignee || form.changePriority || form.addLabels.length > 0 || form.removeLabels.length > 0

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!hasChange || saving) return
    const added = new Set(form.addLabels.map((name) => name.trim().toLowerCase()))
    if (form.removeLabels.some((name) => added.has(name.trim().toLowerCase()))) {
      setErrors({ removeLabels: CONFLICT_ERROR })
      return
    }
    const input: BulkIssueUpdate = { ids }
    if (form.changeStatus) input.status = form.status
    if (form.changeAssignee) input.assigneeId = form.assigneeId
    if (form.changePriority) input.priority = form.priority
    if (form.addLabels.length > 0) input.addLabels = form.addLabels
    if (form.removeLabels.length > 0) input.removeLabels = form.removeLabels

    setSaving(true)
    setErrors({})
    setFormError(null)
    try {
      await onApply(input)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not update the issues'
      if (err instanceof ApiError && err.field && FIELD_ERRORS.includes(err.field)) setErrors({ [err.field]: message })
      else setFormError(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit ${count} ${noun}`}
      width={560}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Applying…' : `Apply to ${count} ${noun}`}
            type="submit"
            form={FORM_ID}
            disabled={!hasChange || saving}
          />
        </>
      }
    >
      <form id={FORM_ID} className="list-dialog" onSubmit={onSubmit} noValidate>
        {formError && <p className="list-dialog__error" role="alert">{formError}</p>}

        <div className="list-dialog__change">
          <label className="list-dialog__toggle">
            <input type="checkbox" checked={form.changeStatus} onChange={(e) => set('changeStatus', e.target.checked)} />
            Change status
          </label>
          <label htmlFor="bulk-status" className="visually-hidden">Status</label>
          <OptionSelect id="bulk-status" options={STATUS_OPTIONS} value={form.status} onChange={(v) => set('status', v)} disabled={!form.changeStatus} />
          {errors.status && <p className="form-field__error" role="alert">{errors.status}</p>}
        </div>

        <div className="list-dialog__change">
          <label className="list-dialog__toggle">
            <input type="checkbox" checked={form.changeAssignee} onChange={(e) => set('changeAssignee', e.target.checked)} disabled={users === null} />
            Change assignee
          </label>
          <label htmlFor="bulk-assignee" className="visually-hidden">Assignee</label>
          <UserPicker
            id="bulk-assignee"
            users={users ?? []}
            value={form.assigneeId}
            onChange={(id) => set('assigneeId', id)}
            allowClear
            placeholder="Unassigned"
            disabled={!form.changeAssignee || users === null}
          />
          {users === null && <p className="list-dialog__hint">People couldn&apos;t be loaded</p>}
          {errors.assigneeId && <p className="form-field__error" role="alert">{errors.assigneeId}</p>}
        </div>

        <div className="list-dialog__change">
          <label className="list-dialog__toggle">
            <input type="checkbox" checked={form.changePriority} onChange={(e) => set('changePriority', e.target.checked)} />
            Change priority
          </label>
          <label htmlFor="bulk-priority" className="visually-hidden">Priority</label>
          <OptionSelect id="bulk-priority" options={PRIORITY_OPTIONS} value={form.priority} onChange={(v) => set('priority', v)} disabled={!form.changePriority} />
          {errors.priority && <p className="form-field__error" role="alert">{errors.priority}</p>}
        </div>

        <FormField label="Add labels" htmlFor="bulk-add-labels" error={errors.addLabels}>
          <LabelsInput id="bulk-add-labels" value={form.addLabels} suggestions={labels} onChange={(v) => set('addLabels', v)} />
        </FormField>

        <FormField label="Remove labels" htmlFor="bulk-remove-labels" error={errors.removeLabels}>
          <LabelsInput id="bulk-remove-labels" value={form.removeLabels} suggestions={selectedLabels} onChange={(v) => set('removeLabels', v)} />
        </FormField>
      </form>
    </Modal>
  )
}
