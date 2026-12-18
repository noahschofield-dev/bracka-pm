import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import { makeIssue } from '../../test/fixtures'
import * as api from './api'
import { useIssues } from './useIssues'

vi.mock('./api')

const a = makeIssue({ id: 'a', title: 'Alpha' })
const child = makeIssue({ id: 'child', parentId: 'a' })
const b = makeIssue({ id: 'b' })
const opsIssue = makeIssue({ id: 'ops', projectId: 'p-ops', number: 1, key: 'OPS-1' })

beforeEach(() => vi.resetAllMocks())

describe('useIssues: projects', () => {
  it('loads the issues of the project it is given', async () => {
    vi.mocked(api.listIssues).mockResolvedValue([a])
    const { result } = renderHook(() => useIssues('p-brk'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(api.listIssues).toHaveBeenCalledWith('p-brk')
  })

  it('E38: switching project loads the new project and ignores a slow reply for the old one', async () => {
    let resolveBrk!: (issues: (typeof a)[]) => void
    vi.mocked(api.listIssues).mockImplementation((id: string) =>
      id === 'p-brk' ? new Promise((r) => (resolveBrk = r)) : Promise.resolve([opsIssue]),
    )
    const { result, rerender } = renderHook(({ id }) => useIssues(id), { initialProps: { id: 'p-brk' } })
    rerender({ id: 'p-ops' })
    await waitFor(() => expect(result.current.issues).toEqual([opsIssue]))
    await act(async () => {
      resolveBrk([a, b])
    })
    expect(result.current.issues).toEqual([opsIssue])
    expect(result.current.loading).toBe(false)
  })

  it('addIssue ignores an issue from another project and adds one from this project', async () => {
    vi.mocked(api.listIssues).mockResolvedValue([a])
    const { result } = renderHook(() => useIssues('p-brk'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    act(() => result.current.addIssue(opsIssue))
    expect(result.current.issues).toEqual([a])
    act(() => result.current.addIssue(b))
    expect(result.current.issues).toEqual([a, b])
  })

  it('moveToProject removes every moved id (not optimistic) and returns the result', async () => {
    vi.mocked(api.listIssues).mockResolvedValue([a, child, b])
    const { result } = renderHook(() => useIssues('p-brk'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    let resolve!: (r: { issue: typeof a; movedIds: string[] }) => void
    vi.mocked(api.moveIssueToProject).mockReturnValue(new Promise((r) => (resolve = r)))
    let pending!: Promise<unknown>
    act(() => {
      pending = result.current.moveToProject('a', { projectId: 'p-ops' })
    })
    expect(result.current.issues).toHaveLength(3) // nothing changes until the server answers
    const reply = { issue: { ...a, projectId: 'p-ops' }, movedIds: ['a', 'child'] }
    await act(async () => {
      resolve(reply)
      await pending
    })
    expect(api.moveIssueToProject).toHaveBeenCalledWith('a', { projectId: 'p-ops' })
    expect(result.current.issues).toEqual([b])
    await expect(pending).resolves.toEqual(reply)
  })

  it('moveToProject on failure leaves the issues alone and rethrows', async () => {
    vi.mocked(api.listIssues).mockResolvedValue([a, b])
    const { result } = renderHook(() => useIssues('p-brk'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    const err = new ApiError('BRK-1 is under BRK-2, which stays in Bracka. Moving it removes that link.', 400, { field: 'detach' })
    vi.mocked(api.moveIssueToProject).mockRejectedValue(err)
    await act(async () => {
      await expect(result.current.moveToProject('a', { projectId: 'p-ops' })).rejects.toBe(err)
    })
    expect(result.current.issues).toEqual([a, b])
  })

  it('E46: an edit refused because the project was archived rolls back to the old value and rethrows the server message', async () => {
    vi.mocked(api.listIssues).mockResolvedValue([a])
    const { result } = renderHook(() => useIssues('p-brk'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    const err = new ApiError("Bracka is archived, so it can't be changed. Restore it first.", 400)
    vi.mocked(api.updateIssue).mockRejectedValue(err)
    await act(async () => {
      await expect(result.current.updateIssue('a', { title: 'Changed' })).rejects.toBe(err)
    })
    expect(result.current.issues[0].title).toBe('Alpha')
  })
})
