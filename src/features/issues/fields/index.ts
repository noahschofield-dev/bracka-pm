// The only import path the dialog and panel use for Syncfusion pickers and the editor.
// Tests replace this module with native-input fakes (src/test/fakeFields.tsx).
import { lazy } from 'react'

export { default as TypeSelect } from './TypeSelect'
export { default as ParentPicker } from './ParentPicker'
export { default as UserPicker } from './UserPicker'
export { default as OptionSelect } from './OptionSelect'
export { default as DateInput } from './DateInput'
export { default as LabelsInput } from './LabelsInput'
export { default as MultiOptionSelect } from './MultiOptionSelect'
/** Lazy: the rich text editor is large, so it loads when a description is first opened. */
export const DescriptionEditor = lazy(() => import('./DescriptionEditor'))
