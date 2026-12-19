import { useMemo, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import { ApiError } from '../../lib/api'
import { findType, type Hierarchy } from '../../../shared/hierarchy.ts'
import type { Issue } from '../../../shared/issue.ts'
import { ParentPicker, TypeSelect } from './fields'
import { conversionTypes, preferredType, subtaskParentOptions } from './conversions'
import './ConvertIssueModal.scss'

export type ConvertKind = 'subtask' | 'promote' | 'type'

/** What the dialog asks for. `typeId` is only there when the type changes. */
export interface ConvertChange {
  parentId?: string | null
  typeId?: string
}

interface ConvertIssueModalProps {
  open: boolean
  kind: ConvertKind
  issue: Issue | null
  issues: Issue[]
  hierarchy: Hierarchy | null
  onClose: () => void
  /** Rejects with the server's error, which is shown in the dialog. */
  onSubmit: (change: ConvertChange) => Promise<void>
}

const FORM_ID = 'convert-issue-form'

const TITLES: Record<ConvertKind, (code: string) => string> = {
  subtask: (code) => `Make ${code} a subtask`,
  promote: (code) => `Promote ${code}`,
  type: (code) => `Change the type of ${code}`,
}
const BUTTONS: Record<ConvertKind, string> = { subtask: 'Move', promote: 'Promote', type: 'Change type' }

/**
 * "Make subtask of…", "Promote" (when the type has to change) and "Change type…". The type list holds
 * only the types that fit the parent and child issues. Choosing another parent can change the type in
 * the same step.
 */
export default function ConvertIssueModal({ open, kind, issue, issues, hierarchy, onClose, onSubmit }: ConvertIssueModalProps) {
  const [parentId, setParentId] = useState<string | null>(issue?.parentId ?? null)
  const [typeId, setTypeId] = useState<string>(issue?.typeId ?? '')
  const [error, setError] = useState<{ message: string; field: 'parentId' | 'typeId' } | null>(null)
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)

  const oldParent = issue?.parentId ? issues.find((i) => i.id === issue.parentId) : undefined
  const targetParentId = kind === 'promote' ? (oldParent?.parentId ?? null) : kind === 'subtask' ? parentId : (issue?.parentId ?? null)
  const types = useMemo(
    () => (issue && hierarchy ? conversionTypes(issues, hierarchy, issue, targetParentId) : []),
    [issue, issues, hierarchy, targetParentId],
  )
  const targetParent = targetParentId ? issues.find((i) => i.id === targetParentId) : undefined
  const preferred = issue && hierarchy ? preferredType(hierarchy, types, issue, targetParent?.typeId ?? null) : null
  // The chosen type, or the preferred one when the choice no longer fits the parent.
  const chosenType = types.some((t) => t.id === typeId) ? typeId : (preferred ?? '')

  // Every time the dialog opens it starts from the issue's current parent and type.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setParentId(issue?.parentId ?? null)
      setTypeId(issue?.typeId ?? '')
      setError(null)
      setSaving(false)
    }
  }

  const options = useMemo(
    () => (kind === 'subtask' && issue && hierarchy ? subtaskParentOptions(issues, hierarchy, issue) : []),
    [kind, issue, issues, hierarchy],
  )
  const code = issue ? issue.key : ''
  const parentChanged = kind === 'subtask' && parentId !== (issue?.parentId ?? null)
  const typeChanged = !!issue && chosenType !== '' && chosenType !== issue.typeId
  const unchanged = kind === 'promote' ? chosenType === '' : !parentChanged && !typeChanged

  function pickParent(next: string | null) {
    setParentId(next)
    if (!issue || !hierarchy) return
    const nextTypes = conversionTypes(issues, hierarchy, issue, next)
    const nextParent = next ? issues.find((i) => i.id === next) : undefined
    setTypeId(preferredType(hierarchy, nextTypes, issue, nextParent?.typeId ?? null) ?? issue.typeId)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!issue || unchanged || busy.current) return
    busy.current = true
    setSaving(true)
    setError(null)
    const change: ConvertChange = {}
    if (parentChanged) change.parentId = parentId
    if (typeChanged) change.typeId = chosenType
    try {
      await onSubmit(change)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not change the issue'
      const field = err instanceof ApiError ? err.field : undefined
      setError({ message, field: field === 'typeId' || kind !== 'subtask' ? 'typeId' : 'parentId' })
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const newTypeName = hierarchy && typeChanged ? findType(hierarchy, chosenType)?.type.name : undefined
  const hint =
    kind === 'subtask'
      ? `Choose a new parent. ${code} goes to the end of its children.`
      : kind === 'promote'
        ? `${code} moves ${targetParent ? `under ${targetParent.key}` : 'to the top level'}, right after ${oldParent?.key ?? 'its parent'}.`
        : null

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={issue ? TITLES[kind](code) : 'Change issue'}
      width={480}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton title={saving ? 'Saving…' : BUTTONS[kind]} type="submit" form={FORM_ID} disabled={unchanged || saving} />
        </>
      }
    >
      <form id={FORM_ID} className="convert-dialog" onSubmit={submit} noValidate>
        {hint && <p className="convert-dialog__hint">{hint}</p>}
        {kind === 'subtask' && (
          <>
            {options.length === 0 && <p className="convert-dialog__hint">No issue in this project can be the parent of {code}.</p>}
            <FormField label="Parent" htmlFor="convert-issue-parent" error={error?.field === 'parentId' ? error.message : null}>
              <ParentPicker id="convert-issue-parent" options={options} value={parentId} onChange={pickParent} disabled={saving} />
            </FormField>
          </>
        )}
        {hierarchy && (
          <FormField label="Type" htmlFor="convert-issue-type" error={error?.field === 'typeId' ? error.message : null}>
            <TypeSelect
              id="convert-issue-type"
              hierarchy={hierarchy}
              value={chosenType}
              typeIds={types.map((t) => t.id)}
              onChange={setTypeId}
              disabled={saving}
            />
          </FormField>
        )}
        <p className="convert-dialog__hint">Only types that fit its parent and child issues are listed.</p>
        <p className="convert-dialog__notice" role="status">
          {newTypeName ? `${code} will become a different type: ${newTypeName}.` : ''}
        </p>
      </form>
    </Modal>
  )
}
