import { useEffect, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import type { HierarchyScheme, IssueTypeIconName } from '../../../shared/hierarchy.ts'
import {
  DEFAULT_PROJECT_COLOR,
  DEFAULT_PROJECT_ICON,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_KEY_MAX,
  PROJECT_NAME_MAX,
  type Project,
  type ProjectUpdate,
} from '../../../shared/project.ts'
import type { Workflow } from '../../../shared/workflow.ts'
import { ApiError } from '../../lib/api'
import IconColorFields from '../hierarchy/IconColorFields'
import { createProject, updateProject } from './api'
import './ProjectModal.scss'

interface ProjectModalProps {
  open: boolean
  onClose: () => void
  /** Create a project, or edit an existing one. */
  mode: { kind: 'add' } | { kind: 'edit'; project: Project }
  onSaved: (project: Project) => void
  /** The schemes to choose from when creating, or null when they couldn't be loaded. */
  schemes: HierarchyScheme[] | null
  /** True while the schemes are still loading. */
  schemesLoading?: boolean
  /** The workflows to choose from when creating, or null when they couldn't be loaded. */
  workflows?: Workflow[] | null
  /** True while the workflows are still loading. */
  workflowsLoading?: boolean
}

const FORM_ID = 'project-form'
const FIELDS = ['name', 'key', 'description', 'icon', 'color', 'schemeId', 'workflowId']

/** Dialog to create or edit a project. Remount it (change its `key`) to reset the form. */
export default function ProjectModal({
  open,
  onClose,
  mode,
  onSaved,
  schemes,
  schemesLoading = false,
  workflows = null,
  workflowsLoading = false,
}: ProjectModalProps) {
  const original = mode.kind === 'edit' ? mode.project : null
  const nameRef = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const [name, setName] = useState(original?.name ?? '')
  const [key, setKey] = useState(original?.key ?? '')
  const [description, setDescription] = useState(original?.description ?? '')
  const [icon, setIcon] = useState<IssueTypeIconName>(original?.icon ?? DEFAULT_PROJECT_ICON)
  const [color, setColor] = useState(original?.color ?? DEFAULT_PROJECT_COLOR)
  // Empty until the user picks one: then the default scheme is shown and sent.
  const [pickedSchemeId, setPickedSchemeId] = useState('')
  const schemeId = pickedSchemeId || (schemes?.find((scheme) => scheme.isDefault) ?? schemes?.[0])?.id || ''
  // Same for the workflow.
  const [pickedWorkflowId, setPickedWorkflowId] = useState('')
  const workflowId = pickedWorkflowId || (workflows?.find((workflow) => workflow.isDefault) ?? workflows?.[0])?.id || ''
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) nameRef.current?.focus()
  }, [open])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setFieldErrors({})
    setFormError(null)
    setSaving(true)
    try {
      const trimmedDescription = description.trim()
      if (original) {
        // Send only what changed.
        const changes: ProjectUpdate = {}
        if (name.trim() !== original.name) changes.name = name
        if (key.trim().toUpperCase() !== original.key) changes.key = key
        if (trimmedDescription !== (original.description ?? '')) {
          changes.description = trimmedDescription === '' ? null : trimmedDescription
        }
        if (icon !== original.icon) changes.icon = icon
        if (color !== original.color) changes.color = color
        if (Object.keys(changes).length === 0) {
          onClose()
          return
        }
        onSaved(await updateProject(original.id, changes))
      } else {
        onSaved(
          await createProject({
            name,
            key,
            icon,
            color,
            ...(schemes && schemeId ? { schemeId } : {}),
            ...(workflows && workflowId ? { workflowId } : {}),
            ...(trimmedDescription !== '' ? { description: trimmedDescription } : {}),
          }),
        )
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save the project'
      const field = err instanceof ApiError ? err.field : undefined
      if (field && FIELDS.includes(field)) setFieldErrors({ [field]: message })
      else setFormError(message)
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const adding = mode.kind === 'add'
  const nextKey = key.trim().toUpperCase()
  const renaming = original !== null && nextKey !== '' && nextKey !== original.key
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={adding ? 'Create project' : 'Edit project'}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Saving…' : adding ? 'Create project' : 'Save'}
            type="submit"
            form={FORM_ID}
            disabled={saving}
          />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="project-form">
        {formError && <p className="project-form__error" role="alert">{formError}</p>}
        <FormField label="Name" htmlFor="project-name" error={fieldErrors.name}>
          <input
            ref={nameRef}
            id="project-name"
            className="form-control"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={PROJECT_NAME_MAX}
            required
          />
        </FormField>
        <FormField label="Key" htmlFor="project-key" error={fieldErrors.key}>
          <input
            id="project-key"
            className="form-control"
            value={key}
            onChange={(e) => setKey(e.target.value.toUpperCase())}
            maxLength={PROJECT_KEY_MAX}
            autoCapitalize="characters"
            spellCheck={false}
            aria-describedby="project-key-hint"
            required
          />
          <p id="project-key-hint" className="project-form__hint">
            2 to 10 letters or digits, starting with a letter. Work items show as {nextKey || 'KEY'}-12.
          </p>
          {renaming && original && (
            <p className="project-form__hint project-form__hint--warning" role="status">
              Work items will be renamed, e.g. {original.key}-12 becomes {nextKey}-12. The old key keeps working.
            </p>
          )}
        </FormField>
        <FormField label="Description" htmlFor="project-description" error={fieldErrors.description}>
          <textarea
            id="project-description"
            className="form-control"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={PROJECT_DESCRIPTION_MAX}
          />
        </FormField>
        {adding && (
          <FormField label="Hierarchy scheme" htmlFor="create-project-scheme" error={fieldErrors.schemeId}>
            {schemes ? (
              <select
                id="create-project-scheme"
                className="form-control"
                value={schemeId}
                onChange={(e) => setPickedSchemeId(e.target.value)}
              >
                {schemes.map((scheme) => (
                  <option key={scheme.id} value={scheme.id}>{scheme.name}</option>
                ))}
              </select>
            ) : schemesLoading ? (
              <p className="project-form__hint" role="status">Loading hierarchies…</p>
            ) : (
              <p className="project-form__hint">Hierarchies couldn't be loaded. The default will be used.</p>
            )}
          </FormField>
        )}
        {adding && (
          <FormField label="Workflow" htmlFor="create-project-workflow" error={fieldErrors.workflowId}>
            {workflows ? (
              <select
                id="create-project-workflow"
                className="form-control"
                value={workflowId}
                onChange={(e) => setPickedWorkflowId(e.target.value)}
              >
                {workflows.map((workflow) => (
                  <option key={workflow.id} value={workflow.id}>{workflow.name}</option>
                ))}
              </select>
            ) : workflowsLoading ? (
              <p className="project-form__hint" role="status">Loading workflows…</p>
            ) : (
              <p className="project-form__hint">Workflows couldn't be loaded. The default will be used.</p>
            )}
          </FormField>
        )}
        <IconColorFields name="project" icon={icon} color={color} onIconChange={setIcon} onColorChange={setColor} />
        {(fieldErrors.icon || fieldErrors.color) && (
          <p className="project-form__error" role="alert">{fieldErrors.icon ?? fieldErrors.color}</p>
        )}
      </form>
    </Modal>
  )
}
