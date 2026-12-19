import { useEffect, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import { ApiError } from '../../lib/api'
import { HIERARCHY_NAME_MAX, type Hierarchy } from '../../../shared/hierarchy.ts'
import { createLevel, updateLevel } from './api'

interface LevelModalProps {
  open: boolean
  onClose: () => void
  /** The scheme the level belongs to. */
  schemeId: string
  /** Add a level at this position, or rename the level with this id. */
  mode: { kind: 'add'; position: number } | { kind: 'rename'; id: string; name: string }
  onSaved: (hierarchy: Hierarchy) => void
  /** Called instead of showing an error here when the server refuses because issues are in the way. */
  onRefused?: (error: ApiError) => void
}

const FORM_ID = 'level-form'

/** Dialog to add a level or rename one. Remount it (change its `key`) to reset the form. */
export default function LevelModal({ open, onClose, schemeId, mode, onSaved, onRefused }: LevelModalProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(mode.kind === 'rename' ? mode.name : '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Blocks a second submit that arrives before React re-renders (a fast double click).
  const submitting = useRef(false)

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setError(null)
    setSaving(true)
    try {
      const hierarchy =
        mode.kind === 'add'
          ? await createLevel(schemeId, { name, position: mode.position })
          : await updateLevel(schemeId, mode.id, { name })
      onSaved(hierarchy)
    } catch (err) {
      if (err instanceof ApiError && err.conflicts && onRefused) {
        onRefused(err)
        return
      }
      setError(err instanceof Error ? err.message : 'Could not save the level')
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
      title={adding ? 'Add level' : 'Rename level'}
      width={420}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Saving…' : adding ? 'Add level' : 'Save'}
            type="submit"
            form={FORM_ID}
            disabled={saving}
          />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit}>
        <FormField label="Name" htmlFor="level-name" error={error}>
          <input
            ref={inputRef}
            id="level-name"
            className="form-control"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={HIERARCHY_NAME_MAX}
            required
          />
        </FormField>
      </form>
    </Modal>
  )
}
