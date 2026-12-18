import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import {
  defaultType,
  findType,
  typesOnLevelAbove,
  typesOnLevelBelow,
  type Hierarchy,
} from '../../../shared/hierarchy.ts'
import {
  DEFAULT_PRIORITY,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_TITLE_MAX,
  issueKey,
  type Issue,
  type IssuePriority,
  type NewIssue,
} from '../../../shared/issue.ts'
import type { UserSummary } from '../../../shared/user.ts'
import { ApiError } from '../../lib/api'
import { createIssue } from './api'
import {
  DescriptionEditor,
  DateInput,
  LabelsInput,
  OptionSelect,
  ParentPicker,
  TypeSelect,
  UserPicker,
} from './fields'
import { ISSUE_FIELD_LABELS, dateOrderError, isBlankHtml, parentOptions, parseEstimate } from './issueForm'
import PriorityIcon from './PriorityIcon'
import './CreateIssueModal.scss'

interface CreateIssueModalProps {
  open: boolean
  onClose: () => void
  onCreated: (issue: Issue, opts: { keepOpen: boolean }) => void
  hierarchy: Hierarchy | null
  issues: Issue[]
  /** Null when the people couldn't be loaded. */
  users: UserSummary[] | null
  labels: string[]
  currentUser: UserSummary | null
  /** Add child mode: the parent is preset and the type is limited to the level below it. */
  parentId?: string | null
}

const FORM_ID = 'create-issue-form'

interface FormValues {
  typeId: string
  title: string
  description: string
  parentId: string | null
  assigneeId: string | null
  reporterId: string | null
  priority: IssuePriority
  startDate: string | null
  dueDate: string | null
  labels: string[]
  estimate: string
}

const priorityOptions = ISSUE_PRIORITIES.map((value) => ({
  value,
  label: ISSUE_PRIORITY_LABELS[value],
  icon: <PriorityIcon priority={value} />,
}))

const sameLabels = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i])

/**
 * Centered dialog for creating an issue. Remount it (change its `key`) for a fresh form:
 * BoardPage does that every time the dialog opens.
 */
export default function CreateIssueModal({
  open,
  onClose,
  onCreated,
  hierarchy,
  issues,
  users,
  labels,
  currentUser,
  parentId: presetParentId = null,
}: CreateIssueModalProps) {
  const presetParent = presetParentId ? issues.find((i) => i.id === presetParentId) : undefined
  const allowedTypeIds = useMemo(
    () => (hierarchy && presetParent ? typesOnLevelBelow(hierarchy, presetParent.typeId).map((t) => t.id) : undefined),
    [hierarchy, presetParent],
  )

  const [initial] = useState<FormValues>(() => {
    const first = allowedTypeIds?.[0]
    return {
      typeId: first ?? (hierarchy ? (defaultType(hierarchy)?.id ?? '') : ''),
      title: '',
      description: '',
      parentId: presetParent?.id ?? null,
      assigneeId: null,
      reporterId: currentUser?.id ?? null,
      priority: DEFAULT_PRIORITY,
      startDate: null,
      dueDate: null,
      labels: [],
      estimate: '',
    }
  })
  const [values, setValues] = useState<FormValues>(initial)
  const [editorKey, setEditorKey] = useState(0)
  const [createAnother, setCreateAnother] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const savingRef = useRef(false)
  const titleRef = useRef<HTMLInputElement>(null)
  const discardRef = useRef<HTMLDivElement>(null)

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }))

  // Put the cursor in the summary when the dialog opens.
  useEffect(() => {
    if (open) titleRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (confirmDiscard) discardRef.current?.querySelector('button')?.focus()
  }, [confirmDiscard])

  const dirty =
    values.typeId !== initial.typeId ||
    values.title !== initial.title ||
    !isBlankHtml(values.description) ||
    values.parentId !== initial.parentId ||
    values.assigneeId !== initial.assigneeId ||
    values.reporterId !== initial.reporterId ||
    values.priority !== initial.priority ||
    values.startDate !== initial.startDate ||
    values.dueDate !== initial.dueDate ||
    !sameLabels(values.labels, initial.labels) ||
    values.estimate !== initial.estimate

  function requestClose() {
    if (confirmDiscard) {
      keepEditing()
      return
    }
    if (dirty && !saving) setConfirmDiscard(true)
    else onClose()
  }

  function keepEditing() {
    setConfirmDiscard(false)
    titleRef.current?.focus()
  }

  function onTypeChange(typeId: string) {
    setValues((current) => {
      let parentId = current.parentId
      if (hierarchy && parentId && !parentOptions(issues, hierarchy, typeId).some((o) => o.id === parentId)) {
        parentId = null
      }
      return { ...current, typeId, parentId }
    })
  }

  const parentChoices = useMemo(
    () => (hierarchy && values.typeId ? parentOptions(issues, hierarchy, values.typeId) : []),
    [hierarchy, issues, values.typeId],
  )
  const topLevel = hierarchy !== null && values.typeId !== '' && typesOnLevelAbove(hierarchy, values.typeId).length === 0
  const typeKnown = hierarchy !== null && findType(hierarchy, values.typeId) !== null
  const peopleReady = users !== null
  const meId = currentUser?.id ?? null

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (savingRef.current) return

    const errors: Record<string, string> = {}
    const title = values.title.trim()
    if (title === '') errors.title = 'Summary is required'
    const orderProblem = dateOrderError(values.startDate, values.dueDate)
    if (orderProblem) errors.dueDate = orderProblem
    const estimate = parseEstimate(values.estimate)
    if ('error' in estimate) errors.estimate = estimate.error
    setFieldErrors(errors)
    setFormError(null)
    if (Object.keys(errors).length > 0) {
      if (errors.title) titleRef.current?.focus()
      return
    }

    const payload: NewIssue = { title, priority: values.priority }
    if (hierarchy && typeKnown) payload.typeId = values.typeId
    if (values.parentId) payload.parentId = values.parentId
    if (peopleReady && values.assigneeId) payload.assigneeId = values.assigneeId
    if (peopleReady && values.reporterId) payload.reporterId = values.reporterId
    if (values.startDate) payload.startDate = values.startDate
    if (values.dueDate) payload.dueDate = values.dueDate
    if (values.labels.length > 0) payload.labels = values.labels
    if ('value' in estimate && estimate.value !== null) payload.estimate = estimate.value
    if (!isBlankHtml(values.description)) {
      payload.description = values.description
      payload.descriptionFormat = 'html'
    }

    savingRef.current = true
    setSaving(true)
    try {
      const created = await createIssue(payload)
      onCreated(created, { keepOpen: createAnother })
      if (createAnother) {
        setValues((current) => ({
          ...initial,
          typeId: current.typeId,
          parentId: current.parentId,
          assigneeId: current.assigneeId,
          reporterId: meId,
        }))
        setEditorKey((key) => key + 1)
        setAnnouncement(`${issueKey(created.number)} created.`)
        titleRef.current?.focus()
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not create the issue'
      const field = err instanceof ApiError ? err.field : undefined
      if (field && field !== 'status' && field in ISSUE_FIELD_LABELS) {
        setFieldErrors({ [field]: message })
      } else {
        setFormError(message)
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  function onFormKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      if (!savingRef.current) e.currentTarget.requestSubmit()
    }
  }

  const errorFor = (...fields: string[]) => fields.map((f) => fieldErrors[f]).find(Boolean) ?? null
  const peopleHint = !peopleReady ? <p className="create-issue-form__hint">People couldn&apos;t be loaded</p> : null
  const userList = users ?? []

  const footer = confirmDiscard ? (
    <div ref={discardRef} className="create-issue-discard" role="alert">
      <span>Discard this issue? Your changes will be lost.</span>
      <div className="create-issue-discard__actions">
        <PageButton title="Keep editing" variant="secondary" onClick={keepEditing} />
        <PageButton title="Discard" variant="danger" onClick={onClose} />
      </div>
    </div>
  ) : (
    <>
      <label className="create-issue-form__another">
        <input type="checkbox" checked={createAnother} onChange={(e) => setCreateAnother(e.target.checked)} /> Create another
      </label>
      <PageButton title="Cancel" variant="tertiary" onClick={requestClose} disabled={saving} />
      <PageButton title={saving ? 'Creating…' : 'Create issue'} type="submit" form={FORM_ID} disabled={saving} />
    </>
  )

  return (
    <Modal open={open} onClose={requestClose} title="Create issue" width={720} footer={footer}>
      <form id={FORM_ID} onSubmit={onSubmit} onKeyDown={onFormKeyDown} className="create-issue-form" noValidate>
        {formError && <p className="create-issue-form__error" role="alert">{formError}</p>}

        <FormField label="Type" htmlFor="issue-type" error={errorFor('typeId')}>
          {hierarchy ? (
            <TypeSelect id="issue-type" hierarchy={hierarchy} value={values.typeId} onChange={onTypeChange} typeIds={allowedTypeIds} />
          ) : (
            <p className="create-issue-form__hint">Issue types couldn&apos;t be loaded. The default type will be used.</p>
          )}
        </FormField>

        <FormField label="Summary" htmlFor="issue-title" error={errorFor('title')}>
          <input
            ref={titleRef}
            id="issue-title"
            className="form-control"
            value={values.title}
            onChange={(e) => set('title', e.target.value)}
            maxLength={ISSUE_TITLE_MAX}
            required
            placeholder="What needs to be done?"
          />
        </FormField>

        <FormField label="Description" htmlFor="issue-description" error={errorFor('description', 'descriptionFormat')}>
          <Suspense
            fallback={<textarea className="form-control" aria-label="Description" placeholder="Loading editor…" disabled />}
          >
            <DescriptionEditor key={editorKey} id="issue-description" value="" onChange={(html) => set('description', html)} />
          </Suspense>
        </FormField>

        <FormField label="Parent" htmlFor="issue-parent" error={errorFor('parentId')}>
          {topLevel ? (
            <p className="create-issue-form__hint">Top-level issues have no parent.</p>
          ) : (
            <ParentPicker
              id="issue-parent"
              options={parentChoices}
              value={values.parentId}
              onChange={(id) => set('parentId', id)}
              disabled={!hierarchy}
            />
          )}
        </FormField>

        <FormField label="Assignee" htmlFor="issue-assignee" error={errorFor('assigneeId')}>
          <UserPicker
            id="issue-assignee"
            users={userList}
            value={values.assigneeId}
            onChange={(id) => set('assigneeId', id)}
            allowClear
            placeholder="Unassigned"
            disabled={!peopleReady}
          />
          {peopleHint}
          {currentUser && peopleReady && values.assigneeId !== currentUser.id && (
            <button type="button" className="issue-link-button" onClick={() => set('assigneeId', currentUser.id)}>
              Assign to me
            </button>
          )}
        </FormField>

        <FormField label="Reporter" htmlFor="issue-reporter" error={errorFor('reporterId')}>
          <UserPicker
            id="issue-reporter"
            users={userList}
            value={values.reporterId}
            onChange={(id) => set('reporterId', id)}
            allowClear={false}
            placeholder="No reporter"
            disabled={!peopleReady}
          />
          {currentUser && peopleReady && values.reporterId !== currentUser.id && (
            <button
              type="button"
              className="issue-link-button"
              aria-label="Make me the reporter"
              onClick={() => set('reporterId', currentUser.id)}
            >
              Assign to me
            </button>
          )}
        </FormField>

        <FormField label="Priority" htmlFor="issue-priority" error={errorFor('priority')}>
          <OptionSelect
            id="issue-priority"
            options={priorityOptions}
            value={values.priority}
            onChange={(priority) => set('priority', priority)}
          />
        </FormField>

        <div className="create-issue-form__row">
          <FormField label="Start date" htmlFor="issue-start-date" error={errorFor('startDate')}>
            <DateInput id="issue-start-date" value={values.startDate} onChange={(v) => set('startDate', v)} />
          </FormField>
          <FormField label="Due date" htmlFor="issue-due-date" error={errorFor('dueDate')}>
            <DateInput id="issue-due-date" value={values.dueDate} min={values.startDate} onChange={(v) => set('dueDate', v)} />
          </FormField>
        </div>

        <FormField label="Labels" htmlFor="issue-labels" error={errorFor('labels')}>
          <LabelsInput id="issue-labels" value={values.labels} suggestions={labels} onChange={(v) => set('labels', v)} />
        </FormField>

        <FormField label="Estimate" htmlFor="issue-estimate" error={errorFor('estimate')}>
          <input
            id="issue-estimate"
            className="form-control"
            type="number"
            min={0}
            max={9999}
            step={1}
            inputMode="numeric"
            value={values.estimate}
            onChange={(e) => set('estimate', e.target.value)}
          />
        </FormField>

        <p className="create-issue-form__live" role="status">{announcement}</p>
      </form>
    </Modal>
  )
}
