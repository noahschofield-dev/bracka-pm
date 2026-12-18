import { Suspense, useState, type KeyboardEvent } from 'react'
import { PencilSimpleIcon } from '@phosphor-icons/react'
import PageButton from '../../components/Buttons/PageButton'
import type { IssueUpdate } from '../../../shared/issue.ts'
import type { DescriptionFormat } from '../../../shared/richText.ts'
import { textToHtml } from '../../../shared/richText.ts'
import { DescriptionEditor } from './fields'
import { isBlankHtml } from './issueForm'
import RichTextView from './RichTextView'

interface DescriptionSectionProps {
  description: string | null
  descriptionFormat: DescriptionFormat
  /** Rejects with an Error to show its message and keep the editor open. */
  onSave: (changes: IssueUpdate) => Promise<void>
  /** Hides "Edit description". */
  readOnly?: boolean
}

/** The description in the details panel: read view, and an editor with Save and Cancel. */
export default function DescriptionSection({ description, descriptionFormat, onSave, readOnly = false }: DescriptionSectionProps) {
  const [editing, setEditing] = useState(false)
  const [html, setHtml] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function start() {
    setHtml(description === null ? '' : descriptionFormat === 'html' ? description : textToHtml(description))
    setError(null)
    setEditing(true)
  }

  async function save() {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      await onSave(isBlankHtml(html) ? { description: null } : { description: html, descriptionFormat: 'html' })
      setEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the description')
    } finally {
      setSaving(false)
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation() // keep the panel open
      setEditing(false)
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      void save()
    }
  }

  return (
    <section className="issue-details__section" aria-labelledby="issue-details-description-heading">
      <div className="issue-details__section-head">
        <h4 id="issue-details-description-heading" className="issue-details__label">Description</h4>
        {!editing && !readOnly && (
          <PageButton
            title="Edit description"
            variant="tertiary"
            icon={<PencilSimpleIcon size={14} />}
            onClick={start}
          />
        )}
      </div>
      {editing ? (
        <div onKeyDown={onKeyDown}>
          <Suspense
            fallback={<textarea className="form-control" aria-label="Description" placeholder="Loading editor…" disabled />}
          >
            <DescriptionEditor id="issue-details-description" value={html} onChange={setHtml} autoFocus />
          </Suspense>
          {error && <p className="form-field__error" role="alert">{error}</p>}
          <div className="issue-details__actions">
            <PageButton title={saving ? 'Saving…' : 'Save'} onClick={() => void save()} disabled={saving} />
            <PageButton title="Cancel" variant="tertiary" onClick={() => setEditing(false)} disabled={saving} />
          </div>
        </div>
      ) : description === null ? (
        <p className="issue-details__text is-empty">No description</p>
      ) : descriptionFormat === 'html' ? (
        <RichTextView html={description} className="issue-details__rich" />
      ) : (
        <p className="issue-details__text">{description}</p>
      )}
    </section>
  )
}
