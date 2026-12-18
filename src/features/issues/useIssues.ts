import { useCallback, useEffect, useState } from 'react'
import type { Issue, IssueStatus, IssueUpdate } from '../../../shared/issue.ts'
import { listIssues, updateIssue as saveIssue } from './api'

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

/** Loads the issues and keeps them in sync with edits (optimistic, with rollback). */
export function useIssues() {
  const [issues, setIssues] = useState<Issue[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setIssues(await listIssues())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load issues')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void reload()
  }, [reload])

  const addIssue = useCallback((issue: Issue) => {
    setIssues((current) => [...current, issue])
  }, [])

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

  const moveIssueStatus = useCallback(
    async (id: string, status: IssueStatus) => {
      // The board already shows the card in its new column; mirror that in state, then save.
      setIssues((current) => current.map((issue) => (issue.id === id ? { ...issue, status } : issue)))
      try {
        await saveIssue(id, { status })
      } catch (err) {
        setError(err instanceof Error ? `Could not move the issue: ${err.message}` : 'Could not move the issue')
        void reload() // put the card back where the server says it is
      }
    },
    [reload],
  )

  return { issues, loading, error, setError, reload, addIssue, updateIssue, moveIssueStatus }
}
