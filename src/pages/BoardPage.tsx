import { useMemo, useState } from 'react'
import { PlusIcon, RowsIcon } from '@phosphor-icons/react'
import PageButton from '../components/Buttons/PageButton'
import KanbanBoard from '../components/KanbanBoard/KanbanBoard'
import PageHeader from '../components/PageHeader/PageHeader'
import CreateIssueModal from '../features/issues/CreateIssueModal'
import IssueDetailsPanel from '../features/issues/IssueDetailsPanel'
import { useIssueLookups } from '../features/issues/useIssueLookups'
import { useIssues } from '../features/issues/useIssues'
import { useKeyboardShortcut } from '../hooks/useKeyboardShortcut'
import type { Issue } from '../../shared/issue.ts'
import { computeRollups } from '../../shared/rollup.ts'
import { readGroupBy, writeGroupBy, type GroupBy } from './boardPrefs'
import './BoardPage.scss'

export default function BoardPage() {
  const { issues, loading, error, setError, addIssue, updateIssue, moveIssueStatus } = useIssues()
  const { hierarchy, hierarchyError, users, usersError, labels, addLabels, currentUser } = useIssueLookups()
  const [groupBy, setGroupBy] = useState<GroupBy>(readGroupBy)
  const [createOpen, setCreateOpen] = useState(false)
  // Changing the key remounts the dialog, so every open starts from a fresh form.
  const [createKey, setCreateKey] = useState(0)
  // Set when the dialog was opened with "Add child issue".
  const [createParentId, setCreateParentId] = useState<string | null>(null)
  // The issue shown in the docked details panel. The id is kept after closing so the
  // contents don't vanish while the panel slides shut.
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)

  const rollups = useMemo(() => computeRollups(issues), [issues])

  function openCreate(parentId: string | null) {
    setCreateParentId(parentId)
    setCreateKey((key) => key + 1)
    setCreateOpen(true)
  }

  function onCreated(issue: Issue, { keepOpen }: { keepOpen: boolean }) {
    addIssue(issue)
    addLabels(issue.labels)
    if (!keepOpen) setCreateOpen(false)
  }

  function toggleGroupBy() {
    const next: GroupBy = groupBy === 'assignee' ? 'none' : 'assignee'
    setGroupBy(next)
    writeGroupBy(next)
  }

  async function onUpdate(id: string, changes: Parameters<typeof updateIssue>[1]) {
    const saved = await updateIssue(id, changes)
    if (changes.labels) addLabels(saved.labels)
    return saved
  }

  function openDetails(id: string) {
    setDetailsId(id)
    setDetailsOpen(true)
  }

  useKeyboardShortcut('c', () => openCreate(null), { enabled: !createOpen })

  return (
    <div className="board-page">
      <PageHeader
        title="Board"
        actions={
          <>
            <PageButton
              title="Group by assignee"
              variant="secondary"
              icon={<RowsIcon size={14} />}
              aria-pressed={groupBy === 'assignee'}
              onClick={toggleGroupBy}
            />
            <PageButton title="Create issue" icon={<PlusIcon size={14} weight="bold" />} onClick={() => openCreate(null)} />
          </>
        }
      />
      {error && <p className="board-page__error" role="alert">{error}</p>}
      {hierarchyError && (
        <p className="board-page__error" role="alert">Could not load issue types: {hierarchyError}</p>
      )}
      {usersError && <p className="board-page__error" role="alert">Could not load people: {usersError}</p>}
      <div className="board-page__board">
        {loading ? (
          <p className="board-page__status">Loading…</p>
        ) : (
          <KanbanBoard
            issues={issues}
            hierarchy={hierarchy}
            users={users}
            groupBy={groupBy}
            onMoveIssue={(id, status) => {
              setError(null)
              void moveIssueStatus(id, status)
            }}
            onOpenIssue={openDetails}
          />
        )}
      </div>
      <CreateIssueModal
        key={createKey}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={onCreated}
        hierarchy={hierarchy}
        issues={issues}
        users={users}
        labels={labels}
        currentUser={currentUser}
        parentId={createParentId}
      />
      <IssueDetailsPanel
        open={detailsOpen}
        issue={issues.find((issue) => issue.id === detailsId) ?? null}
        issues={issues}
        hierarchy={hierarchy}
        users={users}
        labels={labels}
        currentUser={currentUser}
        rollups={rollups}
        onClose={() => setDetailsOpen(false)}
        onUpdate={onUpdate}
        onOpenIssue={openDetails}
        onAddChild={(parentId) => openCreate(parentId)}
      />
    </div>
  )
}
