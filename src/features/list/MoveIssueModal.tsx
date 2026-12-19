import { useMemo, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import type { Issue } from '../../../shared/issue.ts'
import { ParentPicker } from '../issues/fields'
import { parentOptions } from '../issues/issueForm'

interface MoveIssueModalProps {
  open: boolean
  issue: Issue | null
  issues: Issue[]
  hierarchy: Hierarchy | null
  onClose: () => void
  /** Rejects with the server's error, which is shown under Parent. */
  onMove: (parentId: string | null) => Promise<void>
}

const FORM_ID = 'move-issue-form'

/** "Move to…": pick a new parent (or none, for the top level). The issue goes to the end of its children. */
export default function MoveIssueModal({ open, issue, issues, hierarchy, onClose, onMove }: MoveIssueModalProps) {
  const [parentId, setParentId] = useState<string | null>(issue?.parentId ?? null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Every time the dialog opens it starts from the issue's current parent.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setParentId(issue?.parentId ?? null)
      setError(null)
      setSaving(false)
    }
  }

  const options = useMemo(
    () => (issue && hierarchy ? parentOptions(issues, hierarchy, issue.typeId, issue.projectId, issue.id) : []),
    [issue, issues, hierarchy],
  )
  const code = issue ? issue.key : ''
  const unchanged = parentId === (issue?.parentId ?? null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!issue || unchanged || saving) return
    setSaving(true)
    setError(null)
    try {
      await onMove(parentId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not move the issue')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={issue ? `Move ${code}` : 'Move issue'}
      width={480}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton title={saving ? 'Moving…' : 'Move'} type="submit" form={FORM_ID} disabled={unchanged || saving} />
        </>
      }
    >
      <form id={FORM_ID} className="list-dialog" onSubmit={onSubmit} noValidate>
        <p className="list-dialog__hint">Choose a new parent. {code} goes to the end of its children.</p>
        <FormField label="Parent" htmlFor="move-issue-parent" error={error}>
          <ParentPicker id="move-issue-parent" options={options} value={parentId} onChange={setParentId} />
        </FormField>
      </form>
    </Modal>
  )
}
