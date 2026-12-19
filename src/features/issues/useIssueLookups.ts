import { useCallback, useEffect, useMemo, useState } from 'react'
import type { HierarchyScheme } from '../../../shared/hierarchy.ts'
import type { UserSummary } from '../../../shared/user.ts'
import { useSession } from '../../lib/auth-client'
import { listSchemes } from '../hierarchy/api'
import { listUsers } from '../users/api'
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
 * The hierarchy schemes (issue types), people and labels that decorate the issue pages, plus the signed-in user.
 * A failure of any of them doesn't block the page, so each has its own error.
 */
export function useIssueLookups() {
  const [schemes, setSchemes] = useState<HierarchyScheme[] | null>(null)
  const [hierarchyError, setHierarchyError] = useState<string | null>(null)
  const [users, setUsers] = useState<UserSummary[] | null>(null)
  const [usersError, setUsersError] = useState<string | null>(null)
  const [labels, setLabels] = useState<string[]>([])
  const { data: session } = useSession()

  useEffect(() => {
    // The issue types, people and labels only decorate the page, so a failure doesn't block it.
    void Promise.allSettled([listSchemes(), listUsers(), listLabels()]).then(
      ([hierarchyResult, usersResult, labelsResult]) => {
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
      },
    )
  }, [])

  const currentUser = useMemo<UserSummary | null>(() => {
    const me = session?.user
    if (!me) return null
    return users?.find((u) => u.id === me.id) ?? { id: me.id, name: me.name, email: me.email }
  }, [session, users])

  const addLabels = useCallback((names: string[]) => {
    setLabels((current) => mergeLabels(current, names))
  }, [])

  return { schemes, hierarchyError, users, usersError, labels, addLabels, currentUser }
}
