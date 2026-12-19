import { useParams } from 'react-router'
import WorkflowEditor from '../features/workflows/WorkflowEditor'

/** Settings page at /settings/workflows/:workflowId: the statuses of one workflow. */
export default function WorkflowPage() {
  const { workflowId = '' } = useParams()
  return <WorkflowEditor key={workflowId} workflowId={workflowId} />
}
