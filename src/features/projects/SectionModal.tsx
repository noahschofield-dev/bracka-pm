import { useEffect, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import { SECTION_NAME_MAX, type Project } from '../../../shared/project.ts'
import { createSection, updateSection } from './api'

interface SectionModalProps {
  open: boolean
  onClose: () => void
  projectId: string
  /** Add a section at the end, or rename the section with this id. */
  mode: { kind: 'add' } | { kind: 'rename'; id: string; name: string }
  /** Called with the server's copy of the whole project. */
  onSaved: (project: Project, sectionName: string) => void
}

const FORM_ID = 'section-form'

/** Dialog to add a section or rename one. Remount it (change its `key`) to reset the form. */
export default function SectionModal({ open, onClose, projectId, mode, onSaved }: SectionModalProps) {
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
      const project =
        mode.kind === 'add'
          ? await createSection(projectId, name)
          : await updateSection(projectId, mode.id, { name })
      onSaved(project, name.trim())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the section')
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
      title={adding ? 'Add section' : 'Rename section'}
      width={420}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Saving…' : adding ? 'Add section' : 'Save'}
            type="submit"
            form={FORM_ID}
            disabled={saving}
          />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit}>
        <FormField label="Name" htmlFor="section-name" error={error}>
          <input
            ref={inputRef}
            id="section-name"
            className="form-control"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={SECTION_NAME_MAX}
            required
          />
        </FormField>
      </form>
    </Modal>
  )
}
