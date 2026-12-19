import { ISSUE_TYPE_COLORS } from '../../../shared/hierarchy.ts'
import './IssueTypeModal.scss'

interface ColorFieldProps {
  /** Prefix for the radio group name, so two forms on a page don't share a group. */
  name: string
  color: string
  onColorChange: (color: string) => void
}

/** The color picker shared by the issue type, project and status dialogs. */
export default function ColorField({ name, color, onColorChange }: ColorFieldProps) {
  return (
    <fieldset className="issue-type-form__group">
      <legend>Color</legend>
      <div className="issue-type-form__options">
        {ISSUE_TYPE_COLORS.map((value) => (
          <label key={value.value} className="issue-type-form__option">
            <input
              type="radio"
              name={`${name}-color`}
              value={value.value}
              checked={color === value.value}
              aria-label={value.name}
              onChange={() => onColorChange(value.value)}
            />
            <span className="issue-type-form__swatch">
              <span className="issue-type-form__color" style={{ background: value.value }} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
