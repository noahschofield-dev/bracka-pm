import { useMemo, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import type { Issue, MoveToProjectBody } from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import IssueTypeIcon from '../hierarchy/IssueTypeIcon'
import { OptionSelect } from './fields'
import './MoveToProjectModal.scss'

interface MoveToProjectModalProps {
  open: boolean
  issue: Issue | null
  /** The issues of the issue's project, to count its descendants and name its parent. */
  issues: Issue[]
  projects: Project[]
  onClose: () => void
  /** Rejects with the server's error, which is shown under Project. */
  onMove: (body: MoveToProjectBody) => Promise<void>
}

const FORM_ID = 'move-to-project-form'

/** Every descendant of `rootId` (any depth). Safe against cycles in bad data. */
function descendantCount(issues: Issue[], rootId: string): number {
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
  return seen.size - 1
}

/** "Move to another project…": the issue and all its descendants get new keys in the chosen project. */
export default function MoveToProjectModal({ open, issue, issues, projects, onClose, onMove }: MoveToProjectModalProps) {
  const targets = useMemo(
    () => projects.filter((p) => p.archivedAt === null && p.id !== issue?.projectId),
    [projects, issue?.projectId],
  )
  const [projectId, setProjectId] = useState<string>(targets[0]?.id ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  // Every time the dialog opens it starts from the first other project.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setProjectId(targets[0]?.id ?? '')
      setError(null)
      setSaving(false)
    }
  }

  const descendants = useMemo(() => (issue ? descendantCount(issues, issue.id) : 0), [issue, issues])
  const parent = issue?.parentId ? issues.find((i) => i.id === issue.parentId) : undefined
  const code = issue?.key ?? ''
  const hasParent = issue?.parentId != null
  const selected = targets.some((p) => p.id === projectId) ? projectId : (targets[0]?.id ?? '')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!issue || selected === '' || savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setError(null)
    try {
      await onMove({ projectId: selected, ...(hasParent ? { detach: true } : {}) })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not move the issue')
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
            disabled={saving || selected === ''}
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
              <OptionSelect id="move-to-project-select" options={options} value={selected} onChange={setProjectId} />
            </FormField>
          </>
        )}
      </form>
    </Modal>
  )
}
