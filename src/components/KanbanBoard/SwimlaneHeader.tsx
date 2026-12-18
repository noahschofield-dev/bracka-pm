import type { HeaderArgs } from '@syncfusion/ej2-react-kanban'

/**
 * The lane name as React text. Without a template Syncfusion writes the lane text with innerHTML
 * and no sanitizing, so a user or section name containing HTML would run as HTML. Every kind of
 * lane must use this as its `template`; never remove it. See README, "Swimlanes".
 */
export default function SwimlaneHeader({ textField }: Pick<HeaderArgs, 'textField'>) {
  return <div className="e-swimlane-text">{textField}</div>
}
