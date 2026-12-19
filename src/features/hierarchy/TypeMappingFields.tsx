import { useId } from 'react'
import type { Hierarchy, TypeMap, TypeUsage } from '../../../shared/hierarchy.ts'
import FormField from '../../components/FormField/FormField'
import './TypeMappingFields.scss'

interface TypeMappingFieldsProps {
  /** The types being replaced, with how many issues use each. */
  used: TypeUsage[]
  /** The hierarchy the types are mapped into. */
  target: Hierarchy
  value: TypeMap
  onChange: (next: TypeMap) => void
  disabled?: boolean
}

const plural = (n: number) => `${n} issue${n === 1 ? '' : 's'}`

/** One native select per type in use, to choose its replacement in the target hierarchy. */
export default function TypeMappingFields({ used, target, value, onChange, disabled }: TypeMappingFieldsProps) {
  const prefix = useId()
  return (
    <div className="type-mapping">
      {used.map((type) => {
        const id = `${prefix}-${type.typeId}`
        return (
          <FormField key={type.typeId} label={`${type.name} (${plural(type.count)})`} htmlFor={id}>
            <select
              id={id}
              className="form-control"
              value={value[type.typeId] ?? ''}
              disabled={disabled}
              onChange={(e) => {
                const next = { ...value }
                if (e.target.value === '') delete next[type.typeId]
                else next[type.typeId] = e.target.value
                onChange(next)
              }}
            >
              <option value="">Choose a type</option>
              {target.levels.map((level) => (
                <optgroup key={level.id} label={level.name}>
                  {level.types.map((option) => (
                    <option key={option.id} value={option.id}>{option.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </FormField>
        )
      })}
    </div>
  )
}
