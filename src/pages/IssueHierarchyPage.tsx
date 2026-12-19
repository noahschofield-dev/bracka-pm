import { useParams } from 'react-router'
import HierarchyEditor from '../features/hierarchy/HierarchyEditor'

/** Settings page at /settings/hierarchy-schemes/:schemeId: the levels and types of one scheme. */
export default function IssueHierarchyPage() {
  const { schemeId = '' } = useParams()
  return <HierarchyEditor key={schemeId} schemeId={schemeId} />
}
