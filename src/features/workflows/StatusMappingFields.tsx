import { useId } from 'react'
import {
  STATUS_CATEGORIES,
  STATUS_CATEGORY_LABELS,
  type StatusMap,
  type StatusUsage,
  type Workflow,
} from '../../../shared/workflow.ts'
import FormField from '../../components/FormField/FormField'
import '../hierarchy/TypeMappingFields.scss'

interface StatusMappingFieldsProps {
  /** The statuses being replaced, with how many issues use each. */
  used: StatusUsage[]
  /** The workflow the statuses are mapped into. */
  target: Workflow
  value: StatusMap
  onChange: (next: StatusMap) => void
  disabled?: boolean
}

const plural = (n: number) => `${n} issue${n === 1 ? '' : 's'}`

/** One native select per status in use, to choose its replacement in the target workflow. */
export default function StatusMappingFields({ used, target, value, onChange, disabled }: StatusMappingFieldsProps) {
  const prefix = useId()
  return (
    <div className="type-mapping">
      {used.map((status) => {
        const id = `${prefix}-${status.statusId}`
        return (
          <FormField key={status.statusId} label={`${status.name} (${plural(status.count)})`} htmlFor={id}>
            <select
              id={id}
              className="form-control"
              value={value[status.statusId] ?? ''}
              disabled={disabled}
              // A cleared status is kept as '', so the dialogs don't fill their suggestion back in.
              onChange={(e) => onChange({ ...value, [status.statusId]: e.target.value })}
            >
              <option value="">Choose a status</option>
              {STATUS_CATEGORIES.map((category) => {
                const options = target.statuses.filter((option) => option.category === category)
                if (options.length === 0) return null
                return (
                  <optgroup key={category} label={STATUS_CATEGORY_LABELS[category]}>
                    {options.map((option) => (
                      <option key={option.id} value={option.id}>{option.name}</option>
                    ))}
                  </optgroup>
                )
              })}
            </select>
          </FormField>
        )
      })}
    </div>
  )
}
