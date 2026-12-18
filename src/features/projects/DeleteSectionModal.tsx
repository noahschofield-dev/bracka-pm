import { useMemo, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import type { Project, ProjectSection } from '../../../shared/project.ts'
import { OptionSelect } from '../issues/fields'
import { deleteSection } from './api'

interface DeleteSectionModalProps {
  open: boolean
  onClose: () => void
  project: Project
  /** The section being deleted. */
  section: ProjectSection
  /** Called with the server's copy of the whole project. */
  onDeleted: (project: Project, destination: ProjectSection) => void
}

const FORM_ID = 'delete-section-form'

/** Asks where a section's work items go, then deletes it. Remount it (change its `key`) for a fresh form. */
export default function DeleteSectionModal({ open, onClose, project, section, onDeleted }: DeleteSectionModalProps) {
  const others = useMemo(() => project.sections.filter((s) => s.id !== section.id), [project.sections, section.id])
  const [moveTo, setMoveTo] = useState(others[0]?.id ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting.current) return
    const destination = others.find((s) => s.id === moveTo)
    if (!destination) return
    submitting.current = true
    setError(null)
    setSaving(true)
    try {
      onDeleted(await deleteSection(project.id, section.id, destination.id), destination)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the section')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Delete "${section.name}"?`}
      width={420}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Deleting…' : 'Delete section'}
            variant="danger"
            type="submit"
            form={FORM_ID}
            disabled={saving || moveTo === ''}
          />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit}>
        <p>Its work items move to the section you choose. No work items are deleted.</p>
        <FormField label="Move its work items to" htmlFor="delete-section-move-to" error={error}>
          <OptionSelect
            id="delete-section-move-to"
            options={others.map((s) => ({ value: s.id, label: s.name }))}
            value={moveTo}
            onChange={setMoveTo}
            disabled={saving}
          />
        </FormField>
      </form>
    </Modal>
  )
}
