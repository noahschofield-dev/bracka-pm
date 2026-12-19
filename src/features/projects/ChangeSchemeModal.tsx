import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import Modal from '../../components/Modal/Modal'
import type { HierarchyConflicts, HierarchyScheme, TypeMap, TypeUsage } from '../../../shared/hierarchy.ts'
import type { Project } from '../../../shared/project.ts'
import { ApiError } from '../../lib/api'
import ConflictAlert from '../hierarchy/ConflictAlert'
import { schemeById, suggestTypeMap } from '../hierarchy/schemes'
import TypeMappingFields from '../hierarchy/TypeMappingFields'
import { getTypeUsage, switchScheme } from './api'
import './ProjectModal.scss'

interface ChangeSchemeModalProps {
  open: boolean
  onClose: () => void
  project: Project
  schemes: HierarchyScheme[] | null
  /** True while the schemes are still loading. */
  schemesLoading?: boolean
  /** Why the schemes couldn't be loaded, if they couldn't. */
  schemesError?: string | null
  /** Loads the schemes again. */
  onRetrySchemes?: () => void
  onSaved: (project: Project) => void
}

const FORM_ID = 'change-scheme-form'

/**
 * Dialog to switch a project to another hierarchy scheme. Every type the project's items use is
 * mapped to a type of the new scheme. Remount it (change its `key`) to reset the form.
 */
export default function ChangeSchemeModal({
  open,
  onClose,
  project,
  schemes,
  schemesLoading = false,
  schemesError = null,
  onRetrySchemes,
  onSaved,
}: ChangeSchemeModalProps) {
  const submitting = useRef(false)
  const selectRef = useRef<HTMLSelectElement>(null)
  const [schemeId, setSchemeId] = useState(project.schemeId)
  const [usage, setUsage] = useState<TypeUsage[] | null>(null)
  const [usageError, setUsageError] = useState<string | null>(null)
  const [typeMap, setTypeMap] = useState<TypeMap>({})
  const [conflict, setConflict] = useState<{ message: string; conflicts?: HierarchyConflicts } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const target = schemeById(schemes, schemeId)
  const changed = schemeId !== project.schemeId
  // Same-named types are preselected, also once the usage arrives after the scheme was picked.
  // Choices the user made win over the suggestion.
  const suggested = useMemo(
    () => (target && changed && usage ? suggestTypeMap(usage, target) : {}),
    [target, changed, usage],
  )
  const mapping = useMemo(() => ({ ...suggested, ...typeMap }), [suggested, typeMap])

  const loadUsage = useCallback(async () => {
    setUsageError(null)
    try {
      setUsage(await getTypeUsage(project.id))
    } catch (err) {
      setUsageError(err instanceof Error ? err.message : 'Could not load the issue types in use')
    }
  }, [project.id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void loadUsage()
  }, [loadUsage])

  useEffect(() => {
    if (open) selectRef.current?.focus()
  }, [open])

  function chooseScheme(id: string) {
    setSchemeId(id)
    setConflict(null)
    setError(null)
    setTypeMap({})
  }

  const showMapping = changed && !!target && !!usage && usage.length > 0
  const allMapped = !showMapping || usage!.every((type) => mapping[type.typeId])
  const canSubmit = changed && !!target && usage !== null && allMapped && !saving

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting.current || !canSubmit) return
    submitting.current = true
    setError(null)
    setConflict(null)
    setSaving(true)
    try {
      const body = showMapping
        ? { schemeId, typeMap: Object.fromEntries(usage!.map((type) => [type.typeId, mapping[type.typeId]])) }
        : { schemeId }
      onSaved(await switchScheme(project.id, body))
    } catch (err) {
      if (err instanceof ApiError && err.conflicts) {
        setConflict({ message: err.message, conflicts: err.conflicts })
      } else if (err instanceof ApiError && err.field === 'typeMap') {
        // Someone added an item of another type since the dialog opened: show it, so it can be mapped.
        setError(err.message)
        try {
          const fresh = await getTypeUsage(project.id)
          setUsage(fresh)
        } catch {
          // The message above stays; "Change scheme" will try again.
        }
      } else {
        setError(err instanceof Error ? err.message : 'Could not change the hierarchy scheme')
      }
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Hierarchy of ${project.name}`}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton
            title={saving ? 'Changing…' : 'Change scheme'}
            type="submit"
            form={FORM_ID}
            disabled={!canSubmit}
          />
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="project-form">
        {conflict && (
          <ConflictAlert message={conflict.message} conflicts={conflict.conflicts} onDismiss={() => setConflict(null)} />
        )}
        {usageError && (
          <p className="project-form__error" role="alert">
            {usageError}{' '}
            <PageButton title="Try again" variant="secondary" onClick={() => void loadUsage()} />
          </p>
        )}
        {!schemes ? (
          schemesLoading ? (
            <p className="project-form__hint" role="status">Loading the hierarchy schemes…</p>
          ) : (
            <p className="project-form__error" role="alert">
              {schemesError ?? "The hierarchy schemes couldn't be loaded."}{' '}
              {onRetrySchemes && <PageButton title="Try again" variant="secondary" onClick={onRetrySchemes} />}
            </p>
          )
        ) : (
          <FormField label="Hierarchy scheme" htmlFor="change-scheme-select" error={error}>
            <select
              ref={selectRef}
              id="change-scheme-select"
              className="form-control"
              value={schemeId}
              disabled={saving}
              onChange={(e) => chooseScheme(e.target.value)}
            >
              {schemes.map((scheme) => (
                <option key={scheme.id} value={scheme.id}>
                  {scheme.name}
                  {scheme.id === project.schemeId ? ' (current)' : ''}
                </option>
              ))}
            </select>
          </FormField>
        )}
        {showMapping && target && usage && (
          <>
            <p className="project-form__hint">
              Choose a type in {target.name} for each type this project uses. Parents, ranks and dates don't change.
            </p>
            <TypeMappingFields used={usage} target={target} value={mapping} onChange={setTypeMap} disabled={saving} />
          </>
        )}
      </form>
    </Modal>
  )
}
