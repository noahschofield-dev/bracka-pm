import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { PlusIcon, XIcon } from '@phosphor-icons/react'
import PageButton from '../../components/Buttons/PageButton'
import FormField from '../../components/FormField/FormField'
import {
  HIERARCHY_MODE_LABELS,
  HIERARCHY_MODES,
  HIERARCHY_NAME_MAX,
  MAX_DEPTH_LIMIT,
  type HierarchyMode,
  type HierarchyScheme,
  type HierarchySettings,
  type SchemeUpdate,
} from '../../../shared/hierarchy.ts'
import ModeDiagram from './ModeDiagram'
import './SchemeRules.scss'

const MODE_TEXT: Record<HierarchyMode, string> = {
  strict: 'A parent is exactly one level above its child, as in Epic > Story > Sub-task.',
  flexible: 'A parent can be on any level above, so a Sub-task can sit directly under an Epic.',
  free: "Any item can go under any other item. Levels don't limit nesting.",
}

const MAX_DEPTH_ERROR = `Max depth must be a whole number from 1 to ${MAX_DEPTH_LIMIT}`

interface SchemeRulesProps {
  /** The saved settings. */
  settings: HierarchySettings
  /** Disables every control (a change is being saved). */
  disabled: boolean
  /** Saves the changes. Resolves with the saved scheme, or null when it was refused (the editor shows why). */
  onSave: (changes: SchemeUpdate) => Promise<HierarchyScheme | null>
}

interface DraftLabel {
  id: number
  text: string
}

let nextLabelId = 0
const makeLabels = (texts: string[]): DraftLabel[] => texts.map((text) => ({ id: nextLabelId++, text }))

type Focus = { kind: 'label'; index: number } | { kind: 'add' } | { kind: 'save' }

/** The "Nesting rules" form of a hierarchy scheme: its mode, and (free mode only) max depth and depth labels. */
export default function SchemeRules({ settings, disabled, onSave }: SchemeRulesProps) {
  const uid = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const pendingFocus = useRef<Focus | null>(null)
  const submitting = useRef(false)

  const savedKey = JSON.stringify(settings)
  const [seenKey, setSeenKey] = useState(savedKey)
  const [mode, setMode] = useState<HierarchyMode>(settings.mode)
  const [maxDepthText, setMaxDepthText] = useState(settings.maxDepth === null ? '' : String(settings.maxDepth))
  // A number input reports '' for text it can't read, so this tells that apart from an empty field.
  const [maxDepthUnreadable, setMaxDepthUnreadable] = useState(false)
  // Changing the key mounts a fresh input, so unreadable text can't linger in the DOM after a reset.
  const [maxDepthKey, setMaxDepthKey] = useState(0)
  const [labels, setLabels] = useState<DraftLabel[]>(() => makeLabels(settings.depthLabels))
  const [errors, setErrors] = useState<{ maxDepth?: string; labels: Record<number, string> }>({ labels: {} })

  function reset() {
    setMode(settings.mode)
    setMaxDepthText(settings.maxDepth === null ? '' : String(settings.maxDepth))
    setMaxDepthUnreadable(false)
    setMaxDepthKey((key) => key + 1)
    setLabels(makeLabels(settings.depthLabels))
    setErrors({ labels: {} })
  }

  // The saved settings changed (saved here, or loaded again): the form starts from them.
  if (seenKey !== savedKey) {
    setSeenKey(savedKey)
    reset()
  }

  // Moves focus once the change that asked for it has been rendered.
  useEffect(() => {
    const target = pendingFocus.current
    if (!target) return
    pendingFocus.current = null
    const form = formRef.current
    if (!form) return
    const selector =
      target.kind === 'label' ? `[data-label-index="${target.index}"]` : target.kind === 'add' ? '[data-focus="add"]' : '[data-focus="save"]'
    form.querySelector<HTMLElement>(selector)?.focus()
  })

  const free = mode === 'free'
  const dirty =
    mode !== settings.mode ||
    (free && maxDepthUnreadable) ||
    maxDepthText.trim() !== (settings.maxDepth === null ? '' : String(settings.maxDepth)) ||
    labels.length !== settings.depthLabels.length ||
    labels.some((label, index) => label.text !== settings.depthLabels[index])
  const losesLimits = settings.mode === 'free' && mode !== 'free' && (settings.maxDepth !== null || settings.depthLabels.length > 0)

  function discard() {
    reset()
    pendingFocus.current = { kind: 'save' }
  }

  function addLabel() {
    setLabels((current) => [...current, ...makeLabels([''])])
    pendingFocus.current = { kind: 'label', index: labels.length }
  }

  function removeLabel(index: number) {
    setLabels((current) => current.filter((_, i) => i !== index))
    setErrors((current) => ({ ...current, labels: {} }))
    pendingFocus.current = labels.length <= 1 ? { kind: 'add' } : { kind: 'label', index: Math.min(index, labels.length - 2) }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting.current || disabled) return

    const changes: SchemeUpdate = {}
    let texts: string[] = []
    const nextErrors: { maxDepth?: string; labels: Record<number, string> } = { labels: {} }
    if (mode !== settings.mode) changes.mode = mode
    if (free) {
      const text = maxDepthText.trim()
      let maxDepth: number | null = null
      // The input's real state: onChange is skipped when the value stays '' (unreadable text vs empty).
      const badInput = formRef.current?.querySelector<HTMLInputElement>('[data-focus="max-depth"]')?.validity.badInput ?? false
      if (badInput) {
        nextErrors.maxDepth = MAX_DEPTH_ERROR
      } else if (text !== '') {
        maxDepth = /^\d+$/.test(text) ? Number(text) : Number.NaN
        if (!(maxDepth >= 1 && maxDepth <= MAX_DEPTH_LIMIT)) nextErrors.maxDepth = MAX_DEPTH_ERROR
      }
      if (!nextErrors.maxDepth && maxDepth !== settings.maxDepth) changes.maxDepth = maxDepth

      // Blank labels at the end are dropped. One in the middle is a mistake.
      texts = labels.map((label) => label.text.trim())
      while (texts.length > 0 && texts[texts.length - 1] === '') texts.pop()
      texts.forEach((text, index) => {
        if (text === '') nextErrors.labels[index] = `Depth ${index + 1} needs a label, or remove it.`
      })
      if (Object.keys(nextErrors.labels).length === 0) {
        const same = texts.length === settings.depthLabels.length && texts.every((text, index) => text === settings.depthLabels[index])
        if (!same) changes.depthLabels = texts
      }
    }
    setErrors(nextErrors)
    if (nextErrors.maxDepth) {
      formRef.current?.querySelector<HTMLElement>('[data-focus="max-depth"]')?.focus()
      return
    }
    const firstBad = Object.keys(nextErrors.labels)[0]
    if (firstBad !== undefined) {
      formRef.current?.querySelector<HTMLElement>(`[data-label-index="${firstBad}"]`)?.focus()
      return
    }
    if (Object.keys(changes).length === 0) {
      // Nothing to send: just drop the blank labels at the end.
      if (free) setLabels((current) => current.slice(0, texts.length))
      return
    }

    submitting.current = true
    try {
      await onSave(changes)
    } finally {
      submitting.current = false
    }
  }

  return (
    <form ref={formRef} className="scheme-rules" onSubmit={(e) => void onSubmit(e)} noValidate>
      <fieldset className="scheme-rules__fieldset">
        <legend className="scheme-rules__legend">Nesting rules</legend>
        <div className="scheme-rules__modes" role="radiogroup" aria-label="Mode">
          {HIERARCHY_MODES.map((value) => (
            <label key={value} className={`scheme-rules__card${mode === value ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name={`${uid}-mode`}
                value={value}
                checked={mode === value}
                disabled={disabled}
                aria-labelledby={`${uid}-${value}-name`}
                aria-describedby={`${uid}-${value}-text`}
                onChange={() => {
                  setMode(value)
                  // The max depth input is unmounted outside free mode, so its unreadable text is gone.
                  setMaxDepthUnreadable(false)
                }}
              />
              <span className="scheme-rules__card-name" id={`${uid}-${value}-name`}>
                {HIERARCHY_MODE_LABELS[value]}
              </span>
              <span className="scheme-rules__card-text" id={`${uid}-${value}-text`}>
                {MODE_TEXT[value]}
              </span>
              <ModeDiagram mode={value} />
            </label>
          ))}
        </div>

        {free && (
          <div className="scheme-rules__free">
            <FormField label="Max depth" htmlFor={`${uid}-max-depth`} error={errors.maxDepth} errorId={`${uid}-max-depth-error`}>
              <input
                key={maxDepthKey}
                id={`${uid}-max-depth`}
                className="form-control scheme-rules__max-depth"
                type="number"
                min={1}
                max={MAX_DEPTH_LIMIT}
                step={1}
                value={maxDepthText}
                disabled={disabled}
                data-focus="max-depth"
                aria-invalid={errors.maxDepth ? true : undefined}
                aria-describedby={errors.maxDepth ? `${uid}-max-depth-error ${uid}-max-depth-hint` : `${uid}-max-depth-hint`}
                onChange={(e) => {
                  setMaxDepthText(e.target.value)
                  setMaxDepthUnreadable(e.target.validity.badInput)
                }}
                // Also follow the native input event: React skips onChange when the value stays ''.
                onInput={(e) => setMaxDepthUnreadable(e.currentTarget.validity.badInput)}
              />
            </FormField>
            <p className="scheme-rules__hint" id={`${uid}-max-depth-hint`}>
              Levels of items, not counting the project or section. Leave empty for no limit.
            </p>

            <div role="group" aria-labelledby={`${uid}-labels-title`} className="scheme-rules__labels">
              <span className="scheme-rules__labels-title" id={`${uid}-labels-title`}>Depth labels</span>
              {labels.map((label, index) => (
                <div key={label.id} className="scheme-rules__label-row">
                  <label className="scheme-rules__label-name" htmlFor={`${uid}-label-${label.id}`}>
                    Depth {index + 1}
                  </label>
                  <input
                    id={`${uid}-label-${label.id}`}
                    className="form-control"
                    value={label.text}
                    maxLength={HIERARCHY_NAME_MAX}
                    disabled={disabled}
                    data-label-index={index}
                    aria-invalid={errors.labels[index] ? true : undefined}
                    aria-describedby={errors.labels[index] ? `${uid}-label-${label.id}-error` : undefined}
                    onChange={(e) =>
                      setLabels((current) => current.map((item) => (item.id === label.id ? { ...item, text: e.target.value } : item)))
                    }
                  />
                  <PageButton
                    variant="tertiary"
                    icon={<XIcon size={14} />}
                    aria-label={`Remove depth label ${index + 1}`}
                    disabled={disabled}
                    onClick={() => removeLabel(index)}
                  />
                  {errors.labels[index] && (
                    <p className="form-field__error scheme-rules__label-error" id={`${uid}-label-${label.id}-error`} role="alert">
                      {errors.labels[index]}
                    </p>
                  )}
                </div>
              ))}
              <PageButton
                variant="secondary"
                className="scheme-rules__add-label"
                icon={<PlusIcon size={12} weight="bold" />}
                title="Add depth label"
                data-focus="add"
                disabled={disabled || labels.length >= MAX_DEPTH_LIMIT}
                onClick={addLabel}
              />
            </div>
          </div>
        )}

        {losesLimits && (
          <p className="scheme-rules__note" role="status">
            Saving removes the max depth and depth labels.
          </p>
        )}

        <div className="scheme-rules__actions">
          <PageButton title="Save rules" type="submit" data-focus="save" data-focus-key="save-rules" disabled={disabled} />
          {dirty && <PageButton title="Discard changes" variant="tertiary" disabled={disabled} onClick={discard} />}
        </div>
      </fieldset>
    </form>
  )
}
