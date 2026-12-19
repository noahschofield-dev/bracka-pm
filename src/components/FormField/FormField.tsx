import type { ReactNode } from 'react'
import './FormField.scss'

interface FormFieldProps {
  label: string
  /** Must match the `id` of the control inside, so clicking the label focuses it. */
  htmlFor: string
  children: ReactNode
  error?: string | null
  /** Optional id for the error text, so the control can point at it with `aria-describedby`. */
  errorId?: string
}

/**
 * Label + control wrapper. Give the control (input, textarea, select) the class `form-control`
 * to get the standard look.
 */
export default function FormField({ label, htmlFor, children, error, errorId }: FormFieldProps) {
  return (
    <div className="form-field">
      <label className="form-field__label" htmlFor={htmlFor}>{label}</label>
      {children}
      {error && <p className="form-field__error" id={errorId} role="alert">{error}</p>}
    </div>
  )
}
