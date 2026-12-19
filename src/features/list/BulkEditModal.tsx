import { useMemo, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import {
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  type BulkIssueUpdate,
  type Issue,
  type IssuePriority,
} from '../../../shared/issue.ts'
import type { UserSummary } from '../../../shared/user.ts'
import { allowedStatuses, type Workflow } from '../../../shared/workflow.ts'
import { ApiError } from '../../lib/api'
import { LabelsInput, OptionSelect, UserPicker } from '../issues/fields'
import PriorityIcon from '../issues/PriorityIcon'
import { mergeLabels } from '../issues/useIssueLookups'
import { StatusDot } from '../workflows/StatusBadge'
import { workflowOfStatus } from '../workflows/workflows'

interface BulkEditModalProps {
  open: boolean
  ids: string[]
  issues: Issue[]
  /** Every workflow, or null while loading or when they couldn't be loaded. */
  workflows: Workflow[] | null
  /** The workflows are still loading (null with no error). */
  workflowsLoading?: boolean
  /** Null when the people couldn't be loaded. */
  users: UserSummary[] | null
  labels: string[]
  onClose: () => void
  /** Rejects with the server's error, which is shown in the dialog. */
  onApply: (input: BulkIssueUpdate) => Promise<void>
}

const FORM_ID = 'bulk-edit-form'
const PRIORITY_OPTIONS = ISSUE_PRIORITIES.map((value) => ({
  value,
  label: ISSUE_PRIORITY_LABELS[value],
  icon: <PriorityIcon priority={value} />,
}))
const CONFLICT_ERROR = "A label can't be added and removed at once"
/** The fields the dialog can show an error under. */
const FIELD_ERRORS = ['assigneeId', 'statusId', 'priority', 'addLabels', 'removeLabels']

interface Form {
  changeStatus: boolean
  /** '' until one is chosen: then the first To do status of the workflow is shown. */
  statusId: string
  changeAssignee: boolean
  assigneeId: string | null
  changePriority: boolean
  priority: IssuePriority
  addLabels: string[]
  removeLabels: string[]
}

const INITIAL: Form = {
  changeStatus: false,
  statusId: '',
  changeAssignee: false,
  assigneeId: null,
  changePriority: false,
  priority: 'medium',
  addLabels: [],
  removeLabels: [],
}

/** Change status, assignee, priority and labels on every selected issue in one request. */
export default function BulkEditModal({ open, ids, issues, workflows, workflowsLoading = false, users, labels, onClose, onApply }: BulkEditModalProps) {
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

  // A status can be set on all selected issues only when they share one workflow.
  const statusWorkflow = useMemo(() => {
    const wanted = new Set(ids)
    const found = new Set<string | undefined>(
      issues.filter((i) => wanted.has(i.id)).map((i) => workflowOfStatus(workflows, i.statusId)?.id),
    )
    if (found.size !== 1) return null
    const [only] = [...found]
    return workflows?.find((workflow) => workflow.id === only) ?? null
  }, [ids, issues, workflows])
  // Only the statuses that every selected issue can move to (the workflow's transitions).
  const allowed = useMemo(() => {
    if (!statusWorkflow) return []
    const wanted = new Set(ids)
    return allowedStatuses(
      statusWorkflow,
      issues.filter((i) => wanted.has(i.id)).map((i) => i.statusId),
    )
  }, [ids, issues, statusWorkflow])
  const statusOptions = useMemo(
    () => allowed.map((status) => ({ value: status.id, label: status.name, icon: <StatusDot color={status.color} /> })),
    [allowed],
  )
  // The first To do status among the options, else the first option.
  const statusValue = allowed.some((status) => status.id === form.statusId)
    ? form.statusId
    : (allowed.find((status) => status.category === 'todo') ?? allowed[0])?.id ?? ''
  const canChangeStatus = statusWorkflow !== null && allowed.length > 0
  const statusHint = !workflows
    ? workflowsLoading
      ? 'Loading statuses…'
      : "Statuses couldn't be loaded."
    : !statusWorkflow
      ? "The selected items use different workflows, so their status can't be changed together."
      : allowed.length === 0
        ? 'The workflow has no status that every selected item can move to.'
        : allowed.length < statusWorkflow.statuses.length
          ? 'Only statuses that every selected item can move to are listed.'
          : null

  const hasChange =
    (form.changeStatus && canChangeStatus) || form.changeAssignee || form.changePriority || form.addLabels.length > 0 || form.removeLabels.length > 0

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!hasChange || saving) return
    const added = new Set(form.addLabels.map((name) => name.trim().toLowerCase()))
    if (form.removeLabels.some((name) => added.has(name.trim().toLowerCase()))) {
      setErrors({ removeLabels: CONFLICT_ERROR })
      return
    }
    const input: BulkIssueUpdate = { ids }
    if (form.changeStatus && canChangeStatus) input.statusId = statusValue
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
            <input
              type="checkbox"
              checked={form.changeStatus}
              onChange={(e) => set('changeStatus', e.target.checked)}
              disabled={!canChangeStatus}
            />
            Change status
          </label>
          <label htmlFor="bulk-status" className="visually-hidden">Status</label>
          <OptionSelect
            id="bulk-status"
            options={statusOptions}
            value={statusValue}
            onChange={(v) => set('statusId', v)}
            disabled={!form.changeStatus || !canChangeStatus}
          />
          {statusHint && <p className="list-dialog__hint">{statusHint}</p>}
          {errors.statusId && <p className="form-field__error" role="alert">{errors.statusId}</p>}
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
