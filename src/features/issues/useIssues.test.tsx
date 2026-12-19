import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import { makeIssue } from '../../test/fixtures'
import * as api from './api'
import { useIssues } from './useIssues'

vi.mock('./api')

const a = makeIssue({ id: 'a', title: 'Old', priority: 'medium', estimate: 1 })
const b = makeIssue({ id: 'b' })

async function loaded() {
  vi.mocked(api.listIssues).mockResolvedValue([a, b])
  const hook = renderHook(() => useIssues('p-brk'))
  await waitFor(() => expect(hook.result.current.loading).toBe(false))
  return hook
}

beforeEach(() => vi.resetAllMocks())

describe('useIssues', () => {
  it('loads the issues', async () => {
    const { result } = await loaded()
    expect(result.current.issues).toEqual([a, b])
    expect(result.current.error).toBeNull()
  })

  it('shows a load error', async () => {
    vi.mocked(api.listIssues).mockRejectedValue(new Error('boom'))
    const { result } = renderHook(() => useIssues('p-brk'))
    await waitFor(() => expect(result.current.error).toBe('boom'))
  })

  it('E44: updates optimistically, then swaps in the server copy', async () => {
    const { result } = await loaded()
    let resolve!: (i: typeof a) => void
    vi.mocked(api.updateIssue).mockReturnValue(new Promise((r) => (resolve = r)))
    let pending!: Promise<unknown>
    act(() => {
      pending = result.current.updateIssue('a', { title: 'New' })
    })
    expect(result.current.issues[0].title).toBe('New')
    await act(async () => {
      resolve({ ...a, title: 'Server', updatedAt: 'later' })
      await pending
    })
    expect(result.current.issues[0]).toMatchObject({ title: 'Server', updatedAt: 'later' })
  })

  it('E44: on failure the old value returns and the error is rethrown', async () => {
    const { result } = await loaded()
    const err = new ApiError('nope', 400, { field: 'title' })
    vi.mocked(api.updateIssue).mockRejectedValue(err)
    await act(async () => {
      await expect(result.current.updateIssue('a', { title: 'New' })).rejects.toBe(err)
    })
    expect(result.current.issues[0].title).toBe('Old')
  })

  it('E45: on failure only the changed keys roll back; a concurrent edit to another field survives', async () => {
    const { result } = await loaded()
    let rejectFirst!: (e: Error) => void
    vi.mocked(api.updateIssue)
      .mockReturnValueOnce(new Promise((_, rej) => (rejectFirst = rej)))
      .mockResolvedValueOnce({ ...a, estimate: 8 })
    let first!: Promise<unknown>
    act(() => {
      first = result.current.updateIssue('a', { title: 'Fails' })
    })
    await act(async () => {
      await result.current.updateIssue('a', { estimate: 8 })
    })
    expect(result.current.issues[0].estimate).toBe(8)
    const settled = first.catch((e) => e)
    await act(async () => {
      rejectFirst(new Error('failed'))
      expect(await settled).toBeInstanceOf(Error)
    })
    expect(result.current.issues[0].title).toBe('Old')
    expect(result.current.issues[0].estimate).toBe(8)
  })

  it('description changes apply the format optimistically', async () => {
    const { result } = await loaded()
    vi.mocked(api.updateIssue).mockReturnValue(new Promise(() => {}))
    act(() => {
      void result.current.updateIssue('a', { description: '<p>x</p>', descriptionFormat: 'html' })
    })
    expect(result.current.issues[0]).toMatchObject({ description: '<p>x</p>', descriptionFormat: 'html' })
  })

  it('moveIssueStatus reloads and reports on failure', async () => {
    const { result } = await loaded()
    vi.mocked(api.updateIssue).mockRejectedValue(new Error('no'))
    vi.mocked(api.listIssues).mockClear()
    vi.mocked(api.listIssues).mockResolvedValue([a, b])
    await act(async () => {
      await result.current.moveIssueStatus('a', 'st-done')
    })
    await waitFor(() => expect(api.listIssues).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(result.current.issues[0].statusId).toBe('st-todo'))
  })

  it('E46: moveIssueStatus keeps the server message after the reload finishes', async () => {
    const { result } = await loaded()
    vi.mocked(api.updateIssue).mockRejectedValue(new ApiError('This project is archived and read-only', 409))
    vi.mocked(api.listIssues).mockResolvedValue([a, b])
    await act(async () => {
      await result.current.moveIssueStatus('a', 'st-done')
    })
    await waitFor(() => expect(result.current.issues[0].statusId).toBe('st-todo'))
    expect(result.current.error).toContain('This project is archived and read-only')
  })

  it('E46: moveIssueStatus still shows the server message when the reload fails', async () => {
    const { result } = await loaded()
    vi.mocked(api.updateIssue).mockRejectedValue(new ApiError('This project is archived and read-only', 409))
    vi.mocked(api.listIssues).mockRejectedValue(new Error('reload down'))
    await act(async () => {
      await result.current.moveIssueStatus('a', 'st-done')
    })
    expect(result.current.error).toBe('Could not move the issue: This project is archived and read-only')
  })

  it('E46: a newer load that starts before the move reload finishes wins; the stale message is not set', async () => {
    const { result } = await loaded()
    vi.mocked(api.updateIssue).mockRejectedValue(new ApiError('This project is archived and read-only', 409))
    let resolveFirst!: (v: (typeof a)[]) => void
    vi.mocked(api.listIssues)
      .mockReturnValueOnce(new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce([a, b])
    let pending!: Promise<boolean>
    await act(async () => {
      pending = result.current.moveIssueStatus('a', 'st-done')
      await Promise.resolve()
    })
    await waitFor(() => expect(api.listIssues).toHaveBeenCalledTimes(2))
    await act(async () => {
      await result.current.reload()
    })
    await act(async () => {
      resolveFirst([a, b])
      await pending
    })
    expect(result.current.error).toBeNull()
    expect(result.current.issues[0].statusId).toBe('st-todo')
  })

  it('moveIssueStatus sets the status and PATCHes only the status', async () => {
    const { result } = await loaded()
    vi.mocked(api.updateIssue).mockResolvedValue({ ...a, statusId: 'st-done', statusCategory: 'done' as const })
    await act(async () => {
      await result.current.moveIssueStatus('a', 'st-done')
    })
    expect(api.updateIssue).toHaveBeenCalledWith('a', { statusId: 'st-done' })
    expect(result.current.issues[0].statusId).toBe('st-done')
  })

  it('addIssue appends', async () => {
    const { result } = await loaded()
    const c = makeIssue({ id: 'c' })
    act(() => result.current.addIssue(c))
    expect(result.current.issues.map((i) => i.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('phase 3 additions', () => {
  it('moveIssue success replaces the issue with the server copy and returns it', async () => {
    const { result } = await loaded()
    const moved = { ...a, parentId: 'p', rank: 'z', updatedAt: 'later' }
    vi.mocked(api.moveIssue).mockResolvedValue(moved)
    let returned: unknown
    await act(async () => {
      returned = await result.current.moveIssue('a', { parentId: 'p' })
    })
    expect(api.moveIssue).toHaveBeenCalledWith('a', { parentId: 'p' })
    expect(returned).toEqual(moved)
    expect(result.current.issues[0]).toEqual(moved)
    expect(result.current.issues[1]).toEqual(b)
  })

  it('moveIssue failure rethrows and leaves the state unchanged', async () => {
    const { result } = await loaded()
    const err = new ApiError('no parent here', 400)
    vi.mocked(api.moveIssue).mockRejectedValue(err)
    await act(async () => {
      await expect(result.current.moveIssue('a', { parentId: 'p' })).rejects.toBe(err)
    })
    expect(result.current.issues).toEqual([a, b])
  })

  it('bulkUpdate replaces the returned issues and returns them', async () => {
    const { result } = await loaded()
    const saved = [{ ...a, statusId: 'st-done', statusCategory: 'done' as const }, { ...b, statusId: 'st-done', statusCategory: 'done' as const }]
    vi.mocked(api.bulkUpdateIssues).mockResolvedValue(saved)
    await act(async () => {
      expect(await result.current.bulkUpdate({ ids: ['a', 'b'], statusId: 'st-done' })).toEqual(saved)
    })
    expect(api.bulkUpdateIssues).toHaveBeenCalledWith({ ids: ['a', 'b'], statusId: 'st-done' })
    expect(result.current.issues.map((i) => i.statusId)).toEqual(['st-done', 'st-done'])
  })

  it('bulkUpdate failure rethrows and leaves the state unchanged', async () => {
    const { result } = await loaded()
    vi.mocked(api.bulkUpdateIssues).mockRejectedValue(new ApiError('x', 400, { field: 'ids' }))
    await act(async () => {
      await expect(result.current.bulkUpdate({ ids: ['a'], statusId: 'st-done' })).rejects.toBeInstanceOf(ApiError)
    })
    expect(result.current.issues).toEqual([a, b])
  })

  it('replaceIssues swaps by id and ignores unknown ids', async () => {
    const { result } = await loaded()
    act(() => result.current.replaceIssues([{ ...b, title: 'Changed' }, makeIssue({ id: 'zzz' })]))
    expect(result.current.issues.map((i) => i.title)).toEqual(['Old', 'Changed'])
    expect(result.current.issues).toHaveLength(2)
  })
})
