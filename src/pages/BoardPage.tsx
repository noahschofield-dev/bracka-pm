import { useCallback, useEffect, useState } from 'react'
import { PlusIcon } from '@phosphor-icons/react'
import PageButton from '../components/Buttons/PageButton'
import KanbanBoard from '../components/KanbanBoard/KanbanBoard'
import PageHeader from '../components/PageHeader/PageHeader'
import { getHierarchy } from '../features/hierarchy/api'
import { listIssues, updateIssue } from '../features/issues/api'
import CreateIssueModal from '../features/issues/CreateIssueModal'
import IssueDetailsPanel from '../features/issues/IssueDetailsPanel'
import type { Hierarchy } from '../../shared/hierarchy.ts'
import type { Issue, IssueStatus } from '../../shared/issue.ts'
import './BoardPage.scss'

export default function BoardPage() {
  const [issues, setIssues] = useState<Issue[]>([])
  const [hierarchy, setHierarchy] = useState<Hierarchy | null>(null)
  const [hierarchyError, setHierarchyError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  // Changing the key remounts the dialog, which clears the form after an issue is created.
  const [createKey, setCreateKey] = useState(0)
  // The issue shown in the docked details panel. The id is kept after closing so the
  // contents don't vanish while the panel slides shut.
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)

  const load = useCallback(async () => {
    // The issue types only decorate the cards, so a failure there doesn't block the board.
    const [issuesResult, hierarchyResult] = await Promise.allSettled([listIssues(), getHierarchy()])
    if (issuesResult.status === 'fulfilled') {
      setIssues(issuesResult.value)
      setError(null)
    } else {
      const reason: unknown = issuesResult.reason
      setError(reason instanceof Error ? reason.message : 'Could not load issues')
    }
    if (hierarchyResult.status === 'fulfilled') {
      setHierarchy(hierarchyResult.value)
      setHierarchyError(null)
    } else {
      const reason: unknown = hierarchyResult.reason
      setHierarchyError(reason instanceof Error ? reason.message : 'Unknown error')
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load()
  }, [load])

  function onCreated(issue: Issue) {
    setIssues((current) => [...current, issue])
    setCreateOpen(false)
    setCreateKey((key) => key + 1)
  }

  async function onMoveIssue(id: string, status: IssueStatus) {
    // The board already shows the card in its new column; mirror that in state, then save.
    setIssues((current) => current.map((issue) => (issue.id === id ? { ...issue, status } : issue)))
    try {
      await updateIssue(id, { status })
    } catch (err) {
      setError(err instanceof Error ? `Could not move the issue: ${err.message}` : 'Could not move the issue')
      void load() // put the card back where the server says it is
    }
  }

  function openDetails(id: string) {
    setDetailsId(id)
    setDetailsOpen(true)
  }

  return (
    <div className="board-page">
      <PageHeader
        title="Board"
        actions={<PageButton title="Create issue" icon={<PlusIcon size={14} weight="bold" />} onClick={() => setCreateOpen(true)} />}
      />
      {error && <p className="board-page__error" role="alert">{error}</p>}
      {hierarchyError && (
        <p className="board-page__error" role="alert">Could not load issue types: {hierarchyError}</p>
      )}
      <div className="board-page__board">
        {loading ? <p className="board-page__status">Loading…</p> : <KanbanBoard issues={issues} hierarchy={hierarchy} onMoveIssue={onMoveIssue} onOpenIssue={openDetails} />}
      </div>
      <CreateIssueModal key={createKey} open={createOpen} onClose={() => setCreateOpen(false)} onCreated={onCreated} />
      <IssueDetailsPanel
        open={detailsOpen}
        issue={issues.find((issue) => issue.id === detailsId) ?? null}
        onClose={() => setDetailsOpen(false)}
      />
    </div>
  )
}
