import {
  ISSUE_TYPE_COLORS,
  ISSUE_TYPE_ICON_LABELS,
  ISSUE_TYPE_ICONS,
  type IssueTypeIconName,
} from '../../../shared/hierarchy.ts'
import IssueTypeIcon from './IssueTypeIcon'
import './IssueTypeModal.scss'

interface IconColorFieldsProps {
  /** Prefix for the radio group names, so two forms on a page don't share a group. */
  name: string
  icon: IssueTypeIconName
  color: string
  onIconChange: (icon: IssueTypeIconName) => void
  onColorChange: (color: string) => void
}

/** The icon and color pickers shared by the issue type and project dialogs. */
export default function IconColorFields({ name, icon, color, onIconChange, onColorChange }: IconColorFieldsProps) {
  return (
    <>
      <fieldset className="issue-type-form__group">
        <legend>Icon</legend>
        <div className="issue-type-form__options">
          {ISSUE_TYPE_ICONS.map((value) => (
            <label key={value} className="issue-type-form__option">
              <input
                type="radio"
                name={`${name}-icon`}
                value={value}
                checked={icon === value}
                aria-label={ISSUE_TYPE_ICON_LABELS[value]}
                onChange={() => onIconChange(value)}
              />
              <span className="issue-type-form__swatch">
                <IssueTypeIcon icon={value} color={color} size={18} />
              </span>
            </label>
          ))}
        </div>
      </fieldset>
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
    </>
  )
}
