// Native-input stand-ins for src/features/issues/fields. The editor (Syncfusion) doesn't run in
// jsdom, and native inputs keep the page tests short. They follow the same props contracts, except
// that LabelsInput reports every change. The real pickers have their own tests. Use these with:
//   vi.mock('./fields', async () => await import('../../test/fakeFields'))
import { useEffect, useState, type ReactNode } from 'react'
import type { Hierarchy } from '../../shared/hierarchy.ts'
import type { UserSummary } from '../../shared/user.ts'
import type { ParentOption } from '../features/issues/issueForm'

interface Common {
  id: string
  disabled?: boolean
}

export function TypeSelect({
  id,
  hierarchy,
  value,
  onChange,
  typeIds,
  disabled,
}: Common & { hierarchy: Hierarchy; value: string; onChange: (typeId: string) => void; typeIds?: string[] }) {
  return (
    <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {hierarchy.levels.map((level) => {
        const types = level.types.filter((t) => !typeIds || typeIds.includes(t.id))
        if (types.length === 0) return null
        return (
          <optgroup key={level.id} label={level.name}>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </optgroup>
        )
      })}
    </select>
  )
}

export function ParentPicker({
  id,
  options,
  value,
  onChange,
  disabled,
}: Common & { options: ParentOption[]; value: string | null; onChange: (id: string | null) => void }) {
  return (
    <select id={id} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">None</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.key} {o.title}
        </option>
      ))}
    </select>
  )
}

export function UserPicker({
  id,
  users,
  value,
  onChange,
  allowClear,
  placeholder,
  disabled,
}: Common & {
  users: UserSummary[]
  value: string | null
  onChange: (id: string | null) => void
  allowClear: boolean
  placeholder: string
}) {
  const unknown = value !== null && !users.some((u) => u.id === value)
  return (
    <select id={id} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
      <option value="" disabled={!allowClear}>
        {placeholder}
      </option>
      {unknown && <option value={value}>Unknown user</option>}
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
        </option>
      ))}
    </select>
  )
}

export function OptionSelect<T extends string>({
  id,
  options,
  value,
  onChange,
  disabled,
}: Common & { options: { value: T; label: string; icon?: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function DateInput({
  id,
  value,
  onChange,
  min,
  disabled,
}: Common & { value: string | null; onChange: (v: string | null) => void; min?: string | null }) {
  return (
    <input
      id={id}
      type="date"
      value={value ?? ''}
      min={min ?? undefined}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value || null)}
    />
  )
}

const parseLabels = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean)

/** Comma-separated labels in a text box. */
export function LabelsInput({
  id,
  value,
  onChange,
  disabled,
}: Common & { value: string[]; suggestions: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(','))
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follow the value from outside
    setText((current) => (parseLabels(current).join(',') === value.join(',') ? current : value.join(',')))
  }, [value])
  return (
    <input
      id={id}
      value={text}
      disabled={disabled}
      onChange={(e) => {
        setText(e.target.value)
        onChange(parseLabels(e.target.value))
      }}
    />
  )
}

/** A textarea whose text is the "HTML". It starts from `value` and keeps its own text. */
export function DescriptionEditor({
  id,
  value,
  onChange,
  autoFocus,
}: {
  id: string
  value: string
  onChange: (html: string) => void
  autoFocus?: boolean
}) {
  const [text, setText] = useState(value)
  return (
    <textarea
      id={id}
      aria-label="Description"
      autoFocus={autoFocus}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        onChange(e.target.value)
      }}
    />
  )
}

/** A native `<select multiple>`. Every change reports the full list of chosen values. */
export function MultiOptionSelect<T extends string>({
  id,
  options,
  value,
  onChange,
  disabled,
}: Common & {
  options: { value: T; label: string; icon?: ReactNode }[]
  value: T[]
  onChange: (v: T[]) => void
  placeholder: string
}) {
  return (
    <select
      id={id}
      multiple
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Array.from(e.target.selectedOptions, (o) => o.value as T))}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}
