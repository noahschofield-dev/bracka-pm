import type { ReactNode } from 'react'
import './FormField.scss'

interface FormFieldProps {
  label: string
  /** Must match the `id` of the control inside, so clicking the label focuses it. */
  htmlFor: string
  children: ReactNode
  error?: string | null
}

/**
 * Label + control wrapper. Give the control (input, textarea, select) the class `form-control`
 * to get the standard look.
 */
export default function FormField({ label, htmlFor, children, error }: FormFieldProps) {
  return (
    <div className="form-field">
      <label className="form-field__label" htmlFor={htmlFor}>{label}</label>
      {children}
      {error && <p className="form-field__error" role="alert">{error}</p>}
    </div>
  )
}
