import { useEffect, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import { ApiError } from '../../lib/api'
import {
  HIERARCHY_NAME_MAX,
  type Hierarchy,
  type IssueType,
  type IssueTypeIconName,
} from '../../../shared/hierarchy.ts'
import { createType, updateType } from './api'
import IconColorFields from './IconColorFields'
import './IssueTypeModal.scss'

interface IssueTypeModalProps {
  open: boolean
  onClose: () => void
  /** The scheme the type belongs to. */
  schemeId: string
  hierarchy: Hierarchy
  /** Add a type to this level, or edit an existing type. */
  mode: { kind: 'add'; levelId: string } | { kind: 'edit'; type: IssueType }
  onSaved: (hierarchy: Hierarchy) => void
  /** Called instead of showing an error here when the server refuses because issues are in the way. */
  onRefused?: (error: ApiError) => void
}

const FORM_ID = 'issue-type-form'

/** Dialog to add or edit an issue type. Remount it (change its `key`) to reset the form. */
export default function IssueTypeModal({
  open,
  onClose,
  schemeId,
  hierarchy,
  mode,
  onSaved,
  onRefused,
}: IssueTypeModalProps) {
  const original = mode.kind === 'edit' ? mode.type : null
  const nameRef = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const [name, setName] = useState(original?.name ?? '')
  const [levelId, setLevelId] = useState(original?.levelId ?? (mode.kind === 'add' ? mode.levelId : ''))
  const [icon, setIcon] = useState<IssueTypeIconName>(original?.icon ?? 'check-square')
  const [color, setColor] = useState(original?.color ?? '#2563eb')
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
        const changes: Parameters<typeof updateType>[2] = {}
        if (name !== original.name) changes.name = name
        if (icon !== original.icon) changes.icon = icon
        if (color !== original.color) changes.color = color
        if (levelId !== original.levelId) changes.levelId = levelId
        if (Object.keys(changes).length === 0) {
          onClose()
          return
        }
        onSaved(await updateType(schemeId, original.id, changes))
      } else {
        onSaved(await createType(schemeId, { levelId, name, icon, color }))
      }
    } catch (err) {
      if (err instanceof ApiError && err.conflicts && onRefused) {
        onRefused(err)
        return
      }
      setError(err instanceof Error ? err.message : 'Could not save the issue type')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const adding = mode.kind === 'add'
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={adding ? 'Add issue type' : 'Edit issue type'}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Saving…' : adding ? 'Add issue type' : 'Save'}
            type="submit"
            form={FORM_ID}
            disabled={saving}
          />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="issue-type-form">
        <FormField label="Name" htmlFor="issue-type-name" error={error}>
          <input
            ref={nameRef}
            id="issue-type-name"
            className="form-control"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={HIERARCHY_NAME_MAX}
            required
          />
        </FormField>
        <FormField label="Level" htmlFor="issue-type-level">
          <select
            id="issue-type-level"
            className="form-control"
            value={levelId}
            onChange={(e) => setLevelId(e.target.value)}
          >
            {hierarchy.levels.map((level) => (
              <option key={level.id} value={level.id}>{level.name}</option>
            ))}
          </select>
        </FormField>
        <IconColorFields
          name="issue-type"
          icon={icon}
          color={color}
          onIconChange={setIcon}
          onColorChange={setColor}
        />
      </form>
    </Modal>
  )
}
