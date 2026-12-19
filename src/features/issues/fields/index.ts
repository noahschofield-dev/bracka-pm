// The only import path the dialogs, panel and list use for the issue pickers and the editor.
// The pickers are our own (components/Select, components/DatePicker). Only the editor is Syncfusion.
// Tests replace this module with native-input fakes (src/test/fakeFields.tsx).
import { lazy } from 'react'
import './fields.scss'

export { default as TypeSelect } from './TypeSelect'
export { default as ParentPicker } from './ParentPicker'
export { default as UserPicker } from './UserPicker'
export { default as OptionSelect } from './OptionSelect'
export { default as DateInput } from './DateInput'
export { default as LabelsInput } from './LabelsInput'
export { default as MultiOptionSelect } from './MultiOptionSelect'
/** Lazy: the rich text editor is large, so it loads when a description is first opened. */
export const DescriptionEditor = lazy(() => import('./DescriptionEditor'))
