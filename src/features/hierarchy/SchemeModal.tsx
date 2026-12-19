import { useEffect, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import { HIERARCHY_NAME_MAX, type HierarchyScheme } from '../../../shared/hierarchy.ts'
import { createScheme, renameScheme } from './api'

interface SchemeModalProps {
  open: boolean
  onClose: () => void
  /** Create a scheme (starting from a copy or empty), or rename one. */
  mode: { kind: 'create'; schemes: HierarchyScheme[] } | { kind: 'rename'; scheme: HierarchyScheme }
  onSaved: (scheme: HierarchyScheme) => void
}

const FORM_ID = 'scheme-form'
const EMPTY = 'empty'
const FREE = 'free'

/** Dialog to create, copy or rename a hierarchy scheme. Remount it (change its `key`) to reset the form. */
export default function SchemeModal({ open, onClose, mode, onSaved }: SchemeModalProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const [name, setName] = useState(mode.kind === 'rename' ? mode.scheme.name : '')
  const [source, setSource] = useState(
    mode.kind === 'create' ? (mode.schemes.find((s) => s.isDefault) ?? mode.schemes[0])?.id ?? EMPTY : EMPTY,
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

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
      onSaved(
        mode.kind === 'rename'
          ? await renameScheme(mode.scheme.id, name)
          : await createScheme({
              name,
              ...(source === FREE ? { mode: 'free' as const } : source !== EMPTY ? { copyFromId: source } : {}),
            }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the scheme')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const creating = mode.kind === 'create'
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={creating ? 'Create scheme' : 'Rename scheme'}
      width={420}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Saving…' : creating ? 'Create scheme' : 'Save'}
            type="submit"
            form={FORM_ID}
            disabled={saving}
          />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="scheme-form">
        <FormField label="Name" htmlFor="scheme-name" error={error}>
          <input
            ref={inputRef}
            id="scheme-name"
            className="form-control"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={HIERARCHY_NAME_MAX}
            required
          />
        </FormField>
        {mode.kind === 'create' && (
          <FormField label="Start from" htmlFor="scheme-source">
            <select
              id="scheme-source"
              className="form-control"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              {mode.schemes.map((scheme) => (
                <option key={scheme.id} value={scheme.id}>Copy of {scheme.name}</option>
              ))}
              <option value={EMPTY}>Empty (one level with the type Task)</option>
              <option value={FREE}>Free nesting (one type, Task)</option>
            </select>
          </FormField>
        )}
      </form>
    </Modal>
  )
}
