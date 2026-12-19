import { LABEL_NAME_MAX } from '../../../../shared/issue.ts'
import TagInput from '../../../components/Select/TagInput'

export interface LabelsInputProps {
  id: string
  value: string[]
  suggestions: string[]
  /** Called once with every label, when focus leaves the control or on Enter in the empty box. */
  onChange: (value: string[]) => void
  disabled?: boolean
}

/** Labels as chips. Type a new label and press Enter, or pick an existing one. */
export default function LabelsInput(props: LabelsInputProps) {
  return <TagInput {...props} placeholder="Add labels" maxLength={LABEL_NAME_MAX} />
}
