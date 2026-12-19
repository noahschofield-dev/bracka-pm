import { useMemo, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import type { HierarchyScheme, TypeMap, TypeUsage } from '../../../shared/hierarchy.ts'
import type { Issue, MoveToProjectBody } from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import { suggestStatusMap, type StatusMap, type StatusUsage, type Workflow } from '../../../shared/workflow.ts'
import { ApiError } from '../../lib/api'
import ConflictAlert from '../hierarchy/ConflictAlert'
import IssueTypeIcon from '../hierarchy/IssueTypeIcon'
import { schemeById, schemeOfType, suggestTypeMap } from '../hierarchy/schemes'
import TypeMappingFields from '../hierarchy/TypeMappingFields'
import StatusMappingFields from '../workflows/StatusMappingFields'
import { workflowById } from '../workflows/workflows'
import { OptionSelect } from './fields'
import './MoveToProjectModal.scss'

interface MoveToProjectModalProps {
  open: boolean
  issue: Issue | null
  /** The issues of the issue's project, to count its descendants and name its parent. */
  issues: Issue[]
  projects: Project[]
  /** Every hierarchy scheme, or null when they couldn't be loaded. */
  schemes: HierarchyScheme[] | null
  /** Every workflow, or null while loading or when they couldn't be loaded. */
  workflows: Workflow[] | null
  /** The workflows are still loading (null with no error). */
  workflowsLoading?: boolean
  onClose: () => void
  /** Rejects with the server's error, which is shown under Project. */
  onMove: (body: MoveToProjectBody) => Promise<void>
}

const FORM_ID = 'move-to-project-form'

/** The ids of `rootId` and every descendant (any depth). Safe against cycles in bad data. */
function subtreeIds(issues: Issue[], rootId: string): Set<string> {
  const children = new Map<string, string[]>()
  for (const i of issues) {
    if (i.parentId) children.set(i.parentId, [...(children.get(i.parentId) ?? []), i.id])
  }
  const seen = new Set<string>([rootId])
  const queue = [rootId]
  while (queue.length > 0) {
    for (const child of children.get(queue.shift()!) ?? []) {
      if (!seen.has(child)) {
        seen.add(child)
        queue.push(child)
      }
    }
  }
  return seen
}

/** The types of the given issues, with counts, ordered by level and then position in their scheme. */
function typesBeingMoved(issues: Issue[], ids: Set<string>, scheme: HierarchyScheme): TypeUsage[] {
  const counts = new Map<string, number>()
  for (const i of issues) if (ids.has(i.id)) counts.set(i.typeId, (counts.get(i.typeId) ?? 0) + 1)
  const usage: TypeUsage[] = []
  for (const level of scheme.levels) {
    for (const type of level.types) {
      const count = counts.get(type.id)
      if (count) usage.push({ typeId: type.id, name: type.name, count })
    }
  }
  return usage
}

/** The statuses of the given issues, with counts, in the order of their workflow. */
function statusesBeingMoved(issues: Issue[], ids: Set<string>, workflows: Workflow[] | null): StatusUsage[] {
  const counts = new Map<string, number>()
  for (const i of issues) if (ids.has(i.id)) counts.set(i.statusId, (counts.get(i.statusId) ?? 0) + 1)
  const usage: StatusUsage[] = []
  for (const workflow of workflows ?? []) {
    for (const status of workflow.statuses) {
      const count = counts.get(status.id)
      if (count) usage.push({ statusId: status.id, name: status.name, category: status.category, count })
    }
  }
  return usage
}

/** "Move to another project…": the issue and all its descendants get new keys in the chosen project. */
export default function MoveToProjectModal({
  open,
  issue,
  issues,
  projects,
  schemes,
  workflows,
  workflowsLoading = false,
  onClose,
  onMove,
}: MoveToProjectModalProps) {
  const targets = useMemo(
    () => projects.filter((p) => p.archivedAt === null && p.id !== issue?.projectId),
    [projects, issue?.projectId],
  )
  const [projectId, setProjectId] = useState<string>(targets[0]?.id ?? '')
  const [typeMap, setTypeMap] = useState<TypeMap>({})
  const [statusMap, setStatusMap] = useState<StatusMap>({})
  const [conflict, setConflict] = useState<{ message: string; conflicts: NonNullable<ApiError['conflicts']> } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  // Every time the dialog opens it starts from the first other project.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setProjectId(targets[0]?.id ?? '')
      setTypeMap({})
      setStatusMap({})
      setConflict(null)
      setError(null)
      setSaving(false)
    }
  }

  const moved = useMemo(() => (issue ? subtreeIds(issues, issue.id) : new Set<string>()), [issue, issues])
  const descendants = Math.max(moved.size - 1, 0)
  const parent = issue?.parentId ? issues.find((i) => i.id === issue.parentId) : undefined
  const code = issue?.key ?? ''
  const hasParent = issue?.parentId != null
  const selected = targets.some((p) => p.id === projectId) ? projectId : (targets[0]?.id ?? '')

  // Another hierarchy scheme in the target: every type being moved must be mapped to a type there.
  const home = projects.find((p) => p.id === issue?.projectId)
  const target = targets.find((p) => p.id === selected)
  const otherScheme = !!home && !!target && home.schemeId !== target.schemeId
  const sourceScheme = issue ? schemeOfType(schemes, issue.typeId) : null
  const targetScheme = schemeById(schemes, target?.schemeId)
  const usage = useMemo(
    () => (sourceScheme ? typesBeingMoved(issues, moved, sourceScheme) : []),
    [issues, moved, sourceScheme],
  )
  const schemesMissing = otherScheme && (!sourceScheme || !targetScheme)
  // Same-named types are preselected for whichever project is shown, including the one the dialog opens on.
  // Choices the user made win over the suggestion.
  const mapping = { ...(otherScheme && targetScheme ? suggestTypeMap(usage, targetScheme) : {}), ...typeMap }
  const mappingComplete = !otherScheme || (!!targetScheme && usage.every((type) => mapping[type.typeId]))

  // Another workflow in the target: every status being moved must be mapped to a status there. This is
  // independent of the type mapping above, and works the same way.
  const otherWorkflow = !!home && !!target && home.workflowId !== target.workflowId
  const targetWorkflow = workflowById(workflows, target?.workflowId)
  const statusUsage = useMemo(() => statusesBeingMoved(issues, moved, workflows), [issues, moved, workflows])
  const workflowsMissing = otherWorkflow && !targetWorkflow
  const statusMapping = { ...(otherWorkflow && targetWorkflow ? suggestStatusMap(statusUsage, targetWorkflow) : {}), ...statusMap }
  const statusMappingComplete = !otherWorkflow || (!!targetWorkflow && statusUsage.every((status) => statusMapping[status.statusId]))

  function chooseProject(id: string) {
    setProjectId(id)
    setConflict(null)
    setTypeMap({})
    setStatusMap({})
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!issue || selected === '' || savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setError(null)
    setConflict(null)
    try {
      await onMove({
        projectId: selected,
        ...(hasParent ? { detach: true } : {}),
        ...(otherScheme ? { typeMap: Object.fromEntries(usage.map((type) => [type.typeId, mapping[type.typeId]])) } : {}),
        ...(otherWorkflow
          ? { statusMap: Object.fromEntries(statusUsage.map((status) => [status.statusId, statusMapping[status.statusId]])) }
          : {}),
      })
    } catch (err) {
      if (err instanceof ApiError && err.conflicts) setConflict({ message: err.message, conflicts: err.conflicts })
      else setError(err instanceof Error ? err.message : 'Could not move the issue')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const options = targets.map((p) => ({
    value: p.id,
    label: p.name,
    icon: <IssueTypeIcon icon={p.icon} color={p.color} />,
  }))
  const keysText =
    descendants > 0
      ? `${code} and its ${descendants} child ${descendants === 1 ? 'issue' : 'issues'} get new keys. Their old keys keep working.`
      : `${code} gets a new key. Its old key keeps working.`

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={issue ? `Move ${code} to another project` : 'Move to another project'}
      width={480}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Moving…' : 'Move'}
            type="submit"
            form={FORM_ID}
            disabled={saving || selected === '' || schemesMissing || workflowsMissing || !mappingComplete || !statusMappingComplete}
          />
        </>
      }
    >
      <form id={FORM_ID} className="move-to-project" onSubmit={onSubmit} noValidate>
        {targets.length === 0 ? (
          <p className="move-to-project__hint">There&apos;s no other project to move it to.</p>
        ) : (
          <>
            <p className="move-to-project__hint">{keysText}</p>
            {hasParent && (
              <p className="move-to-project__hint move-to-project__hint--warning">
                {code} will be removed from its parent {parent?.key ?? 'issue'}.
              </p>
            )}
            <FormField label="Project" htmlFor="move-to-project-select" error={error}>
              <OptionSelect id="move-to-project-select" options={options} value={selected} onChange={chooseProject} />
            </FormField>
            {schemesMissing && <p className="move-to-project__hint move-to-project__hint--warning">Issue types couldn&apos;t be loaded.</p>}
            {otherScheme && targetScheme && !schemesMissing && (
              <>
                <p className="move-to-project__hint">
                  {target?.name} uses another hierarchy, {targetScheme.name}. Choose a type for each type being moved.
                </p>
                <TypeMappingFields used={usage} target={targetScheme} value={mapping} onChange={setTypeMap} disabled={saving} />
              </>
            )}
            {workflowsMissing && (
              <p className="move-to-project__hint move-to-project__hint--warning">
                {workflowsLoading ? 'Loading statuses…' : "Statuses couldn't be loaded."}
              </p>
            )}
            {otherWorkflow && targetWorkflow && (
              <>
                <p className="move-to-project__hint">
                  {target?.name} uses another workflow, {targetWorkflow.name}. Choose a status for each status being moved.
                </p>
                <StatusMappingFields used={statusUsage} target={targetWorkflow} value={statusMapping} onChange={setStatusMap} disabled={saving} />
              </>
            )}
            {conflict && (
              <ConflictAlert message={conflict.message} conflicts={conflict.conflicts} onDismiss={() => setConflict(null)} />
            )}
          </>
        )}
      </form>
    </Modal>
  )
}
