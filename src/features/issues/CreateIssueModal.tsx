import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import {
  childTypes,
  defaultChildType,
  defaultType,
  findType,
  parentTypes,
  type HierarchyScheme,
} from '../../../shared/hierarchy.ts'
import {
  DEFAULT_PRIORITY,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_TITLE_MAX,
  type Issue,
  type IssuePriority,
  type NewIssue,
} from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import type { UserSummary } from '../../../shared/user.ts'
import { ApiError } from '../../lib/api'
import IssueTypeIcon from '../hierarchy/IssueTypeIcon'
import { schemeById } from '../hierarchy/schemes'
import { createIssue, listIssues } from './api'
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
  /** Every hierarchy scheme, or null when they couldn't be loaded. The dialog uses the scheme of the chosen project. */
  schemes: HierarchyScheme[] | null
  /** Every project. Only the active ones can be chosen. */
  projects: Project[]
  /** The project being viewed: the default choice. */
  project: Project
  /** The current project's issues, for the parent choices. */
  issues: Issue[]
  /** Null when the people couldn't be loaded. */
  users: UserSummary[] | null
  labels: string[]
  currentUser: UserSummary | null
  /** Add child mode: the parent is preset and the type is limited to the types that may sit under it (the level below when strict, any lower level when flexible, any type when free). */
  parentId?: string | null
}

const FORM_ID = 'create-issue-form'

interface FormValues {
  projectId: string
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

/** Another project's issues, loaded for the parent choices. */
interface OtherProjectIssues {
  projectId: string
  status: 'loading' | 'ready' | 'failed'
  issues: Issue[]
}

const sameLabels = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i])

/**
 * Centered dialog for creating an issue. Remount it (change its `key`) for a fresh form:
 * BoardPage does that every time the dialog opens.
 */
export default function CreateIssueModal({
  open,
  onClose,
  onCreated,
  schemes,
  projects,
  project,
  issues,
  users,
  labels,
  currentUser,
  parentId: presetParentId = null,
}: CreateIssueModalProps) {
  const presetParent = presetParentId ? issues.find((i) => i.id === presetParentId) : undefined
  /** The hierarchy of a project's scheme: what its issues' types and parents come from. */
  const schemeOfProject = (projectId: string): HierarchyScheme | null =>
    schemeById(schemes, (projects.find((p) => p.id === projectId) ?? (projectId === project.id ? project : undefined))?.schemeId)
  // "Add child issue" uses the parent's home project (the project can't be changed then).
  const initialHierarchy = schemeOfProject(presetParent?.projectId ?? project.id)
  const allowedTypeIds = useMemo(
    () =>
      initialHierarchy && presetParent
        ? childTypes(initialHierarchy, presetParent.typeId).map((t) => t.id)
        : undefined,
    [initialHierarchy, presetParent],
  )

  const [initial] = useState<FormValues>(() => {
    const first =
      (initialHierarchy && presetParent ? defaultChildType(initialHierarchy, presetParent.typeId)?.id : undefined) ??
      allowedTypeIds?.[0]
    return {
      // A child is always in its parent's project.
      projectId: presetParent?.projectId ?? project.id,
      typeId: first ?? (initialHierarchy ? (defaultType(initialHierarchy)?.id ?? '') : ''),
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
  const hierarchy = schemeOfProject(values.projectId)
  const [editorKey, setEditorKey] = useState(0)
  const [createAnother, setCreateAnother] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [other, setOther] = useState<OtherProjectIssues | null>(null)
  // Only the newest request for another project's issues counts.
  const otherRequest = useRef(0)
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
    values.projectId !== initial.projectId ||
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

  function onProjectChange(projectId: string) {
    if (projectId === values.projectId) return
    // The old parent belongs to the old project. On another scheme the type is kept when a type with
    // the same name exists there, and otherwise the scheme's default type is used.
    setValues((current) => {
      const before = schemeOfProject(current.projectId)
      const after = schemeOfProject(projectId)
      let typeId = current.typeId
      if (after && before?.id !== after.id) {
        const oldName = before ? findType(before, current.typeId)?.type.name.toLowerCase() : undefined
        const sameName = after.levels.flatMap((l) => l.types).find((t) => t.name.toLowerCase() === oldName)
        typeId = sameName?.id ?? defaultType(after)?.id ?? ''
      }
      return { ...current, projectId, parentId: null, typeId }
    })
    const request = ++otherRequest.current
    if (projectId === project.id) {
      setOther(null)
      return
    }
    setOther({ projectId, status: 'loading', issues: [] })
    listIssues(projectId).then(
      (loaded) => {
        if (request === otherRequest.current) setOther({ projectId, status: 'ready', issues: loaded })
      },
      () => {
        if (request === otherRequest.current) setOther({ projectId, status: 'failed', issues: [] })
      },
    )
  }

  /**
   * The issues the parent can be picked from: this project's list, or the chosen project's once loaded.
   * In "Add child issue" mode they always come from `issues`, also when the parent's home is another
   * project (it is one of this project's extra items), because the choices never leave that list.
   */
  const otherIssues = other?.issues
  const fromOpenList = presetParentId !== null || values.projectId === project.id
  const parentSource = useMemo(
    () => (fromOpenList ? issues : (otherIssues ?? [])),
    [fromOpenList, issues, otherIssues],
  )
  const parentLoading = !fromOpenList && other?.status === 'loading'
  const parentFailed = !fromOpenList && other?.status === 'failed'

  function onTypeChange(typeId: string) {
    setValues((current) => {
      let parentId = current.parentId
      if (hierarchy && parentId && !parentOptions(parentSource, hierarchy, typeId, current.projectId).some((o) => o.id === parentId)) {
        parentId = null
      }
      return { ...current, typeId, parentId }
    })
  }

  const parentChoices = useMemo(
    () => (hierarchy && values.typeId ? parentOptions(parentSource, hierarchy, values.typeId, values.projectId) : []),
    [hierarchy, parentSource, values.typeId, values.projectId],
  )
  const topLevel = hierarchy !== null && values.typeId !== '' && parentTypes(hierarchy, values.typeId).length === 0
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

    const payload: NewIssue = { projectId: values.projectId, title, priority: values.priority }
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
          projectId: current.projectId,
          typeId: current.typeId,
          parentId: current.parentId,
          assigneeId: current.assigneeId,
          reporterId: meId,
        }))
        setEditorKey((key) => key + 1)
        setAnnouncement(`${created.key} created.`)
        titleRef.current?.focus()
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not create the issue'
      const field = err instanceof ApiError ? err.field : undefined
      if (field && field !== 'statusId' && field in ISSUE_FIELD_LABELS) {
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
  // Active projects only (plus the chosen one, which is the parent's project in "Add child issue" mode).
  const projectOptions = projects
    .filter((p) => p.archivedAt === null || p.id === values.projectId)
    .map((p) => ({
      value: p.id,
      label: p.name,
      icon: <IssueTypeIcon icon={p.icon} color={p.color} />,
    }))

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
    <Modal open={open} onClose={requestClose} title="Create issue" width={1040} footer={footer}>
      <form id={FORM_ID} onSubmit={onSubmit} onKeyDown={onFormKeyDown} className="create-issue-form" noValidate>
        {formError && <p className="create-issue-form__error" role="alert">{formError}</p>}

        <div className="create-issue-form__layout">
          {/* Main column (~3/4): the content of the issue. */}
          <div className="create-issue-form__main">
            <div className="create-issue-form__row">
              <FormField label="Project" htmlFor="issue-project" error={errorFor('projectId')}>
                <OptionSelect
                  id="issue-project"
                  options={projectOptions}
                  value={values.projectId}
                  onChange={onProjectChange}
                  disabled={presetParent !== undefined}
                />
              </FormField>

              <FormField label="Type" htmlFor="issue-type" error={errorFor('typeId')}>
                {hierarchy ? (
                  <TypeSelect id="issue-type" hierarchy={hierarchy} value={values.typeId} onChange={onTypeChange} typeIds={allowedTypeIds} />
                ) : (
                  <p className="create-issue-form__hint">Issue types couldn&apos;t be loaded. The default type will be used.</p>
                )}
              </FormField>
            </div>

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
          </div>

          {/* Sidebar (~1/4): the details, mostly dropdowns. */}
          <aside className="create-issue-form__side" aria-label="Issue details">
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

            <FormField label="Parent" htmlFor="issue-parent" error={errorFor('parentId')}>
              {topLevel ? (
                <p className="create-issue-form__hint">Top-level issues have no parent.</p>
              ) : (
                <ParentPicker
                  id="issue-parent"
                  options={parentChoices}
                  value={values.parentId}
                  onChange={(id) => set('parentId', id)}
                  disabled={!hierarchy || parentLoading || parentFailed}
                />
              )}
              {parentLoading && <p className="create-issue-form__hint" role="status">Loading that project&apos;s issues…</p>}
              {parentFailed && (
                <p className="create-issue-form__hint">
                  Couldn&apos;t load that project&apos;s issues. You can set a parent later.
                </p>
              )}
            </FormField>

            <FormField label="Labels" htmlFor="issue-labels" error={errorFor('labels')}>
              <LabelsInput id="issue-labels" value={values.labels} suggestions={labels} onChange={(v) => set('labels', v)} />
            </FormField>

            <FormField label="Start date" htmlFor="issue-start-date" error={errorFor('startDate')}>
              <DateInput id="issue-start-date" value={values.startDate} onChange={(v) => set('startDate', v)} />
            </FormField>

            <FormField label="Due date" htmlFor="issue-due-date" error={errorFor('dueDate')}>
              <DateInput id="issue-due-date" value={values.dueDate} min={values.startDate} onChange={(v) => set('dueDate', v)} />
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
          </aside>
        </div>

        <p className="create-issue-form__live" role="status">{announcement}</p>
      </form>
    </Modal>
  )
}