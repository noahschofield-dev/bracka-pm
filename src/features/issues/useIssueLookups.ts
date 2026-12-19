import { useCallback, useEffect, useMemo, useState } from 'react'
import type { HierarchyScheme } from '../../../shared/hierarchy.ts'
import type { UserSummary } from '../../../shared/user.ts'
import type { Workflow } from '../../../shared/workflow.ts'
import { useSession } from '../../lib/auth-client'
import { listSchemes } from '../hierarchy/api'
import { listUsers } from '../users/api'
import { listWorkflows } from '../workflows/api'
import { listLabels } from './api'

const message = (reason: unknown, fallback: string) => (reason instanceof Error ? reason.message : fallback)

/** Adds names, case-insensitively and sorted, keeping the first spelling. */
export function mergeLabels(current: string[], added: string[]): string[] {
  const seen = new Set(current.map((name) => name.toLowerCase()))
  const next = [...current]
  for (const name of added) {
    if (seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    next.push(name)
  }
  return next.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()) || a.localeCompare(b))
}

/**
 * The hierarchy schemes (issue types), workflows (statuses), people and labels that decorate the issue pages, plus
 * the signed-in user. A failure of any of them doesn't block the page, so each has its own error. `workflows` is
 * null with no error while loading.
 */
export function useIssueLookups() {
  const [schemes, setSchemes] = useState<HierarchyScheme[] | null>(null)
  const [hierarchyError, setHierarchyError] = useState<string | null>(null)
  const [workflows, setWorkflows] = useState<Workflow[] | null>(null)
  const [workflowsError, setWorkflowsError] = useState<string | null>(null)
  const [users, setUsers] = useState<UserSummary[] | null>(null)
  const [usersError, setUsersError] = useState<string | null>(null)
  const [labels, setLabels] = useState<string[]>([])
  const { data: session } = useSession()

  useEffect(() => {
    // The issue types, people and labels only decorate the page, so a failure doesn't block it.
    void Promise.allSettled([listSchemes(), listUsers(), listLabels(), listWorkflows()]).then(
      ([hierarchyResult, usersResult, labelsResult, workflowsResult]) => {
        if (hierarchyResult.status === 'fulfilled') {
          setSchemes(hierarchyResult.value)
          setHierarchyError(null)
        } else {
          setHierarchyError(message(hierarchyResult.reason, 'Unknown error'))
        }
        if (usersResult.status === 'fulfilled') {
          setUsers(usersResult.value)
          setUsersError(null)
        } else {
          setUsersError(message(usersResult.reason, 'Unknown error'))
        }
        if (labelsResult.status === 'fulfilled') setLabels(labelsResult.value)
        if (workflowsResult.status === 'fulfilled') {
          setWorkflows(workflowsResult.value)
          setWorkflowsError(null)
        } else {
          setWorkflowsError(message(workflowsResult.reason, 'Unknown error'))
        }
      },
    )
  }, [])

  /** Loads the workflows again (after a failure, or when a status may have been deleted). */
  const reloadWorkflows = useCallback(async () => {
    try {
      setWorkflows(await listWorkflows())
      setWorkflowsError(null)
    } catch (err) {
      setWorkflowsError(message(err, 'Unknown error'))
    }
  }, [])

  const currentUser = useMemo<UserSummary | null>(() => {
    const me = session?.user
    if (!me) return null
    return users?.find((u) => u.id === me.id) ?? { id: me.id, name: me.name, email: me.email }
  }, [session, users])

  const addLabels = useCallback((names: string[]) => {
    setLabels((current) => mergeLabels(current, names))
  }, [])

  return { schemes, hierarchyError, workflows, workflowsError, reloadWorkflows, users, usersError, labels, addLabels, currentUser }
}
