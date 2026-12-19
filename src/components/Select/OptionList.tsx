import { Fragment, useEffect, useRef } from 'react'
import { CheckIcon } from '@phosphor-icons/react'
import { optionId, type PickerOption } from './options'

interface OptionListProps<T extends string> {
  id: string
  /** The id of the control that owns the list. It also names the list. */
  labelledBy: string
  options: PickerOption<T>[]
  selected: readonly string[]
  active: number
  onActive: (index: number) => void
  onPick: (option: PickerOption<T>) => void
  /** Shows checkboxes: several options can be selected. */
  multiple?: boolean
  emptyText?: string
}

/** The options inside a picker's popover. The control keeps focus and handles the keyboard. */
export default function OptionList<T extends string>({
  id,
  labelledBy,
  options,
  selected,
  active,
  onActive,
  onPick,
  multiple,
  emptyText = 'No options',
}: OptionListProps<T>) {
  const ref = useRef<HTMLUListElement>(null)
  useEffect(() => {
    // jsdom has no scrollIntoView.
    ref.current?.querySelector('.is-active')?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  return (
    <>
      <ul
        ref={ref}
        id={id}
        role="listbox"
        aria-labelledby={labelledBy}
        aria-multiselectable={multiple || undefined}
        className="option-list"
      >
        {options.map((option, index) => {
          const isSelected = selected.includes(option.value)
          return (
            <Fragment key={option.value}>
              {option.group && option.group !== options[index - 1]?.group && (
                <li role="presentation" className="option-list__group">
                  {option.group}
                </li>
              )}
              <li
                id={optionId(id, index)}
                role="option"
                aria-selected={isSelected}
                className={`option-list__option${index === active ? ' is-active' : ''}${isSelected ? ' is-selected' : ''}`}
                onMouseMove={() => {
                  if (index !== active) onActive(index)
                }}
                onClick={() => onPick(option)}
              >
                {multiple && (
                  <span className="option-list__checkbox" aria-hidden="true">
                    {isSelected && <CheckIcon size={12} weight="bold" />}
                  </span>
                )}
                {option.icon}
                {option.prefix && <span className="option-list__prefix">{option.prefix}</span>}
                <span className="option-list__label">{option.label}</span>
                {option.detail && <span className="option-list__detail">{option.detail}</span>}
                {!multiple && isSelected && (
                  <CheckIcon size={14} weight="bold" className="option-list__check" aria-hidden="true" />
                )}
              </li>
            </Fragment>
          )
        })}
      </ul>
      {options.length === 0 && (
        <p className="option-list__empty" role="status">
          {emptyText}
        </p>
      )}
    </>
  )
}
