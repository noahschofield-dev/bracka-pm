import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  BulkIssueUpdate,
  Issue,
  IssueUpdate,
  MoveIssueBody,
  MoveToProjectBody,
  MoveToProjectResult,
  PromoteIssueBody,
} from '../../../shared/issue.ts'
import type { Workflow } from '../../../shared/workflow.ts'
import { workflowOfStatus } from '../workflows/workflows'
import {
  addIssueToProject,
  bulkUpdateIssues,
  listIssues,
  moveIssue as saveMove,
  moveIssueToProject as saveMoveToProject,
  promoteIssue as savePromote,
  removeIssueFromProject,
  setIssueSection,
  updateIssue as saveIssue,
} from './api'

/**
 * The issue fields an update touches (the description pair is stored in two fields). A new status also
 * sets the category, when the status is known.
 */
function appliedFields(changes: IssueUpdate, workflows: Workflow[] | null): Partial<Issue> {
  const { description, descriptionFormat, ...rest } = changes
  const applied: Partial<Issue> = { ...rest }
  if (changes.statusId !== undefined) {
    const category = workflowOfStatus(workflows, changes.statusId)?.statuses.find((s) => s.id === changes.statusId)?.category
    if (category) applied.statusCategory = category
  }
  if (description !== undefined) {
    applied.description = description
    applied.descriptionFormat = description === null ? 'text' : (descriptionFormat ?? 'text')
  }
  return applied
}

/** Loads one project's issues and keeps them in sync with edits (optimistic, with rollback). */
export function useIssues(projectId: string, workflows: Workflow[] | null = null) {
  const [issues, setIssues] = useState<Issue[]>([])
  // Read through a ref so the callbacks below stay stable when the workflows load or change.
  const workflowsRef = useRef(workflows)
  useEffect(() => {
    workflowsRef.current = workflows
  }, [workflows])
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

  /**
   * Adds a created issue. One from another project doesn't belong on this board and is ignored, unless
   * its parent is loaded here (a child of an item that was added to this project from another).
   */
  const addIssue = useCallback(
    (issue: Issue) => {
      setIssues((current) => {
        if (issue.projectId !== projectId && !current.some((other) => other.id === issue.parentId)) return current
        return [...current, issue]
      })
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
      const applied = appliedFields(changes, workflowsRef.current)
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

  /** Not optimistic, like moveIssue. On failure the state is unchanged and the error is rethrown. */
  const promoteIssue = useCallback(
    async (id: string, body: PromoteIssueBody): Promise<Issue> => {
      const saved = await savePromote(id, body)
      replaceIssues([saved])
      return saved
    },
    [replaceIssues],
  )

  /**
   * Not optimistic. The moved issue and its descendants get new keys. They leave this project's list
   * unless the issue is still in this project (it was one of its extra items), in which case the list
   * is reloaded. On failure the state is unchanged and the error is rethrown.
   */
  const moveToProject = useCallback(
    async (id: string, body: MoveToProjectBody): Promise<MoveToProjectResult> => {
      const result = await saveMoveToProject(id, body)
      const stays =
        result.issue.projectId === projectId || result.issue.extraProjects.some((p) => p.projectId === projectId)
      if (stays) {
        await reload()
      } else {
        const moved = new Set(result.movedIds)
        setIssues((current) => current.filter((issue) => !moved.has(issue.id)))
      }
      return result
    },
    [projectId, reload],
  )

  /** Not optimistic. Adds the issue to another project and swaps in the server's copy. */
  const addToProject = useCallback(
    async (id: string, targetProjectId: string): Promise<Issue> => {
      const saved = await addIssueToProject(id, targetProjectId)
      replaceIssues([saved])
      return saved
    },
    [replaceIssues],
  )

  /**
   * Not optimistic. Removes the issue from a project. When that is the open project, the issue and its
   * loaded descendants leave the state; otherwise the server's copy is swapped in.
   */
  const removeFromProject = useCallback(
    async (id: string, targetProjectId: string): Promise<Issue> => {
      const saved = await removeIssueFromProject(id, targetProjectId)
      if (targetProjectId === projectId) {
        setIssues((current) => {
          const gone = new Set([id])
          let grew = true
          while (grew) {
            grew = false
            for (const issue of current) {
              if (issue.parentId && gone.has(issue.parentId) && !gone.has(issue.id)) {
                gone.add(issue.id)
                grew = true
              }
            }
          }
          return current.filter((issue) => !gone.has(issue.id))
        })
      } else {
        replaceIssues([saved])
      }
      return saved
    },
    [projectId, replaceIssues],
  )

  /**
   * Optimistic: the section changes at once, then the server's copy is swapped in. On failure only that
   * placement's section goes back, and the error is rethrown.
   */
  const setSection = useCallback(
    async (id: string, targetProjectId: string, sectionId: string): Promise<Issue> => {
      let previous: string | null = null
      const apply = (value: string) => (issue: Issue): Issue =>
        issue.projectId === targetProjectId
          ? { ...issue, sectionId: value }
          : {
              ...issue,
              extraProjects: issue.extraProjects.map((p) => (p.projectId === targetProjectId ? { ...p, sectionId: value } : p)),
            }
      setIssues((current) =>
        current.map((issue) => {
          if (issue.id !== id) return issue
          previous =
            issue.projectId === targetProjectId
              ? issue.sectionId
              : (issue.extraProjects.find((p) => p.projectId === targetProjectId)?.sectionId ?? null)
          return apply(sectionId)(issue)
        }),
      )
      try {
        const saved = await setIssueSection(id, targetProjectId, sectionId)
        setIssues((current) => current.map((issue) => (issue.id === id ? saved : issue)))
        return saved
      } catch (err) {
        const old = previous
        if (old !== null) setIssues((current) => current.map((issue) => (issue.id === id ? apply(old)(issue) : issue)))
        throw err
      }
    },
    [],
  )

  /** All or nothing on the server. On failure the state is unchanged and the error is rethrown. */
  const bulkUpdate = useCallback(
    async (input: BulkIssueUpdate): Promise<Issue[]> => {
      const saved = await bulkUpdateIssues(input)
      replaceIssues(saved)
      return saved
    },
    [replaceIssues],
  )

  /**
   * Saves a status change from the board. Returns false when it failed. On success the server's copy is
   * swapped in, unless the item has moved on to another status meanwhile (a quicker second drag).
   */
  const moveIssueStatus = useCallback(
    async (id: string, statusId: string): Promise<boolean> => {
      // The board already shows the card in its new column; mirror that in state, then save.
      const applied = appliedFields({ statusId }, workflowsRef.current)
      setIssues((current) => current.map((issue) => (issue.id === id ? { ...issue, ...applied } : issue)))
      try {
        const saved = await saveIssue(id, { statusId })
        setIssues((current) => current.map((issue) => (issue.id === id && issue.statusId === statusId ? saved : issue)))
        return true
      } catch (err) {
        const message = err instanceof Error ? `Could not move the issue: ${err.message}` : 'Could not move the issue'
        // Put the card back where the server says it is. A successful reload clears the error,
        // so set the message again afterwards (unless a newer load has started since).
        const load = loadRef.current + 1
        await reload()
        if (loadRef.current === load) setError(message)
        return false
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
    promoteIssue,
    moveToProject,
    addToProject,
    removeFromProject,
    setSection,
    bulkUpdate,
    replaceIssues,
  }
}
