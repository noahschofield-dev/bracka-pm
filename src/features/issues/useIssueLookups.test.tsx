import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ada, bob, scheme, workflow } from '../../test/fixtures'
import * as hierarchyApi from '../hierarchy/api'
import * as workflowsApi from '../workflows/api'
import * as usersApi from '../users/api'
import * as api from './api'
import { mergeLabels, useIssueLookups } from './useIssueLookups'

vi.mock('./api')
vi.mock('../hierarchy/api')
vi.mock('../workflows/api')
vi.mock('../users/api')

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string; name: string; email: string } } }))
vi.mock('../../lib/auth-client', () => ({ useSession: () => ({ data: session.current }) }))

beforeEach(() => {
  vi.resetAllMocks()
  session.current = { user: { id: ada.id, name: ada.name, email: ada.email } }
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow])
})

describe('mergeLabels', () => {
  it('dedupes case-insensitively, keeps the first spelling and sorts', () => {
    expect(mergeLabels(['beta', 'Alpha'], ['ALPHA', 'gamma', 'Beta', 'delta'])).toEqual(['Alpha', 'beta', 'delta', 'gamma'])
  })
  it('does not mutate its input', () => {
    const current = ['b']
    mergeLabels(current, ['a'])
    expect(current).toEqual(['b'])
  })
})

describe('useIssueLookups', () => {
  it('loads schemes, users and labels, and addLabels merges', async () => {
    vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme])
    vi.mocked(usersApi.listUsers).mockResolvedValue([ada, bob])
    vi.mocked(api.listLabels).mockResolvedValue(['b', 'a'])
    const { result } = renderHook(() => useIssueLookups())
    await waitFor(() => expect(result.current.schemes).toEqual([scheme]))
    expect(result.current.users).toEqual([ada, bob])
    expect(result.current.labels).toEqual(['b', 'a'])
    expect(result.current.currentUser).toEqual(ada)
    result.current.addLabels(['A', 'c'])
    await waitFor(() => expect(result.current.labels).toEqual(['a', 'b', 'c']))
  })

  it('currentUser comes from the session when the user is not in users', async () => {
    vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme])
    vi.mocked(usersApi.listUsers).mockResolvedValue([bob])
    vi.mocked(api.listLabels).mockResolvedValue([])
    const { result } = renderHook(() => useIssueLookups())
    await waitFor(() => expect(result.current.users).toEqual([bob]))
    expect(result.current.currentUser).toEqual({ id: ada.id, name: ada.name, email: ada.email })
  })

  it('currentUser is null with no session', async () => {
    session.current = null
    vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme])
    vi.mocked(usersApi.listUsers).mockResolvedValue([])
    vi.mocked(api.listLabels).mockResolvedValue([])
    const { result } = renderHook(() => useIssueLookups())
    await waitFor(() => expect(result.current.schemes).not.toBeNull())
    expect(result.current.currentUser).toBeNull()
  })

  it('a failure of one lookup does not block the others, and has its own error message', async () => {
    vi.mocked(hierarchyApi.listSchemes).mockRejectedValue(new Error('no hierarchy'))
    vi.mocked(usersApi.listUsers).mockRejectedValue('weird')
    vi.mocked(api.listLabels).mockResolvedValue(['x'])
    const { result } = renderHook(() => useIssueLookups())
    await waitFor(() => expect(result.current.hierarchyError).toBe('no hierarchy'))
    expect(result.current.usersError).toBe('Unknown error')
    expect(result.current.schemes).toBeNull()
    expect(result.current.users).toBeNull()
    expect(result.current.labels).toEqual(['x'])
  })
})
