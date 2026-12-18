import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  BulkIssueUpdate,
  Issue,
  IssueStatus,
  IssueUpdate,
  MoveIssueBody,
  MoveToProjectBody,
  MoveToProjectResult,
} from '../../../shared/issue.ts'
import {
  bulkUpdateIssues,
  listIssues,
  moveIssue as saveMove,
  moveIssueToProject as saveMoveToProject,
  updateIssue as saveIssue,
} from './api'

/** The issue fields an update touches (the description pair is stored in two fields). */
function appliedFields(changes: IssueUpdate): Partial<Issue> {
  const { description, descriptionFormat, ...rest } = changes
  const applied: Partial<Issue> = { ...rest }
  if (description !== undefined) {
    applied.description = description
    applied.descriptionFormat = description === null ? 'text' : (descriptionFormat ?? 'text')
  }
  return applied
}

/** Loads one project's issues and keeps them in sync with edits (optimistic, with rollback). */
export function useIssues(projectId: string) {
  const [issues, setIssues] = useState<Issue[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Only the newest load may write state, so a slow reply for another project is ignored.
  const loadRef = useRef(0)

  const reload = useCallback(async () => {
    const load = ++loadRef.current
    try {
      const loaded = await listIssues(projectId)
      if (load !== loadRef.current) return
      setIssues(loaded)
      setError(null)
    } catch (err) {
      if (load !== loadRef.current) return
      setError(err instanceof Error ? err.message : 'Could not load issues')
    } finally {
      if (load === loadRef.current) setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void reload()
  }, [reload])

  /** Adds a created issue. One from another project doesn't belong on this board and is ignored. */
  const addIssue = useCallback(
    (issue: Issue) => {
      if (issue.projectId !== projectId) return
      setIssues((current) => [...current, issue])
    },
    [projectId],
  )

  /**
   * Shows the change at once, saves it, then swaps in the server's copy. On failure only the
   * changed fields go back to their old values (a concurrent edit to another field survives)
   * and the error is rethrown.
   */
  const updateIssue = useCallback(
    async (id: string, changes: IssueUpdate): Promise<Issue> => {
      const applied = appliedFields(changes)
      const keys = Object.keys(applied) as (keyof Issue)[]
      let previous: Partial<Issue> = {}
      setIssues((current) =>
        current.map((issue) => {
          if (issue.id !== id) return issue
          previous = Object.fromEntries(keys.map((key) => [key, issue[key]])) as Partial<Issue>
          return { ...issue, ...applied }
        }),
      )
      try {
        const saved = await saveIssue(id, changes)
        setIssues((current) => current.map((issue) => (issue.id === id ? saved : issue)))
        return saved
      } catch (err) {
        setIssues((current) => current.map((issue) => (issue.id === id ? { ...issue, ...previous } : issue)))
        throw err
      }
    },
    [],
  )

  /** Swaps in the server's copy of each issue (matched by id). */
  const replaceIssues = useCallback((saved: Issue[]) => {
    const byId = new Map(saved.map((issue) => [issue.id, issue]))
    setIssues((current) => current.map((issue) => byId.get(issue.id) ?? issue))
  }, [])

  /** Not optimistic: the server works out the rank. On failure the state is unchanged and the error is rethrown. */
  const moveIssue = useCallback(
    async (id: string, body: MoveIssueBody): Promise<Issue> => {
      const saved = await saveMove(id, body)
      replaceIssues([saved])
      return saved
    },
    [replaceIssues],
  )

  /**
   * Not optimistic. The moved issue and its descendants leave this project's list (they have new keys in
   * another project). On failure the state is unchanged and the error is rethrown.
   */
  const moveToProject = useCallback(async (id: string, body: MoveToProjectBody): Promise<MoveToProjectResult> => {
    const result = await saveMoveToProject(id, body)
    const moved = new Set(result.movedIds)
    setIssues((current) => current.filter((issue) => !moved.has(issue.id)))
    return result
  }, [])

  /** All or nothing on the server. On failure the state is unchanged and the error is rethrown. */
  const bulkUpdate = useCallback(
    async (input: BulkIssueUpdate): Promise<Issue[]> => {
      const saved = await bulkUpdateIssues(input)
      replaceIssues(saved)
      return saved
    },
    [replaceIssues],
  )

  const moveIssueStatus = useCallback(
    async (id: string, status: IssueStatus) => {
      // The board already shows the card in its new column; mirror that in state, then save.
      setIssues((current) => current.map((issue) => (issue.id === id ? { ...issue, status } : issue)))
      try {
        await saveIssue(id, { status })
      } catch (err) {
        const message = err instanceof Error ? `Could not move the issue: ${err.message}` : 'Could not move the issue'
        // Put the card back where the server says it is. A successful reload clears the error,
        // so set the message again afterwards (unless a newer load has started since).
        const load = loadRef.current + 1
        await reload()
        if (loadRef.current === load) setError(message)
      }
    },
    [reload],
  )

  return {
    issues,
    loading,
    error,
    setError,
    reload,
    addIssue,
    updateIssue,
    moveIssueStatus,
    moveIssue,
    moveToProject,
    bulkUpdate,
    replaceIssues,
  }
}
