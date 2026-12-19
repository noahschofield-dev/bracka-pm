import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import { makeIssue } from '../../test/fixtures'
import * as api from './api'
import { useIssues } from './useIssues'

vi.mock('./api')

const extraInOps = { projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z1' }
// An item from BRK that was added to OPS, with a child and a grandchild, as OPS lists them.
const shared = makeIssue({ id: 'shared', number: 5, key: 'BRK-5', title: 'Shared', extraProjects: [extraInOps] })
const kid = makeIssue({ id: 'kid', number: 6, key: 'BRK-6', parentId: 'shared', typeId: 't-story' })
const grand = makeIssue({ id: 'grand', number: 7, key: 'BRK-7', parentId: 'kid', typeId: 't-sub' })
const own = makeIssue({ id: 'own', projectId: 'p-ops', number: 1, key: 'OPS-1', sectionId: 's-ops-1' })

async function openOps(initial = [own, shared, kid, grand]) {
  vi.mocked(api.listIssues).mockResolvedValue(initial)
  const hook = renderHook(() => useIssues('p-ops'))
  await waitFor(() => expect(hook.result.current.loading).toBe(false))
  return hook
}

beforeEach(() => vi.resetAllMocks())

describe('useIssues: items from other projects', () => {
  it('E38: addIssue accepts a new issue from another project when its parent is loaded here', async () => {
    const { result } = await openOps()
    const newKid = makeIssue({ id: 'new', parentId: 'shared', typeId: 't-story' })
    act(() => result.current.addIssue(newKid))
    expect(result.current.issues.map((i) => i.id)).toContain('new')
    const stranger = makeIssue({ id: 'stranger' })
    act(() => result.current.addIssue(stranger))
    expect(result.current.issues.map((i) => i.id)).not.toContain('stranger')
  })

  it('E35: addToProject is not optimistic and swaps in the server copy', async () => {
    vi.mocked(api.listIssues).mockResolvedValue([own, shared])
    const { result } = renderHook(() => useIssues('p-ops'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    const saved = { ...shared, extraProjects: [extraInOps, { projectId: 'p-thr', sectionId: 's-thr-1', rank: 'z2' }] }
    let resolve!: (i: typeof saved) => void
    vi.mocked(api.addIssueToProject).mockReturnValue(new Promise((r) => (resolve = r)))
    let pending!: Promise<unknown>
    act(() => {
      pending = result.current.addToProject('shared', 'p-thr')
    })
    expect(result.current.issues.find((i) => i.id === 'shared')!.extraProjects).toHaveLength(1)
    await act(async () => {
      resolve(saved)
      await pending
    })
    expect(api.addIssueToProject).toHaveBeenCalledWith('shared', 'p-thr')
    expect(result.current.issues.find((i) => i.id === 'shared')).toEqual(saved)
  })

  it('E35: a failed addToProject leaves the state alone and rethrows', async () => {
    const { result } = await openOps()
    const err = new ApiError('BRK-5 is already in Third.', 400, { field: 'projectId' })
    vi.mocked(api.addIssueToProject).mockRejectedValue(err)
    const before = result.current.issues
    await act(async () => {
      await expect(result.current.addToProject('shared', 'p-thr')).rejects.toBe(err)
    })
    expect(result.current.issues).toEqual(before)
  })

  it('E36: removing from the open project removes the item and all its loaded descendants, keeping the rest', async () => {
    const { result } = await openOps()
    vi.mocked(api.removeIssueFromProject).mockResolvedValue({ ...shared, extraProjects: [] })
    await act(async () => {
      await result.current.removeFromProject('shared', 'p-ops')
    })
    expect(api.removeIssueFromProject).toHaveBeenCalledWith('shared', 'p-ops')
    expect(result.current.issues.map((i) => i.id)).toEqual(['own'])
  })

  it('E35: removing from another project swaps in the server copy and keeps the item', async () => {
    const withThird = { ...shared, extraProjects: [extraInOps, { projectId: 'p-thr', sectionId: 's-thr-1', rank: 'z2' }] }
    const { result } = await openOps([own, withThird, kid])
    vi.mocked(api.removeIssueFromProject).mockResolvedValue(shared)
    await act(async () => {
      await result.current.removeFromProject('shared', 'p-thr')
    })
    expect(result.current.issues.map((i) => i.id)).toEqual(['own', 'shared', 'kid'])
    expect(result.current.issues.find((i) => i.id === 'shared')!.extraProjects).toEqual([extraInOps])
  })

  it('E35: setSection in an extra project changes only that placement at once and swaps in the server copy', async () => {
    const { result } = await openOps()
    let resolve!: (i: typeof shared) => void
    vi.mocked(api.setIssueSection).mockReturnValue(new Promise((r) => (resolve = r)))
    let pending!: Promise<unknown>
    act(() => {
      pending = result.current.setSection('shared', 'p-ops', 's-ops-2')
    })
    const optimistic = result.current.issues.find((i) => i.id === 'shared')!
    expect(optimistic.extraProjects[0].sectionId).toBe('s-ops-2')
    expect(optimistic.sectionId).toBe('s-brk-1')
    const saved = { ...shared, extraProjects: [{ ...extraInOps, sectionId: 's-ops-2' }] }
    await act(async () => {
      resolve(saved)
      await pending
    })
    expect(api.setIssueSection).toHaveBeenCalledWith('shared', 'p-ops', 's-ops-2')
    expect(result.current.issues.find((i) => i.id === 'shared')).toEqual(saved)
  })

  it('E35: setSection in the home project changes sectionId only; the extra placement stays', async () => {
    const { result } = await openOps()
    let resolve!: (i: typeof shared) => void
    vi.mocked(api.setIssueSection).mockReturnValue(new Promise((r) => (resolve = r)))
    let pending!: Promise<unknown>
    act(() => {
      pending = result.current.setSection('shared', 'p-brk', 's-brk-2')
    })
    const optimistic = result.current.issues.find((i) => i.id === 'shared')!
    expect(optimistic.sectionId).toBe('s-brk-2')
    expect(optimistic.extraProjects[0].sectionId).toBe('s-ops-1')
    await act(async () => {
      resolve({ ...shared, sectionId: 's-brk-2' })
      await pending
    })
  })

  it('E35: a failed setSection puts only that placement\'s section back and rethrows', async () => {
    const { result } = await openOps()
    const err = new ApiError('Section not found', 400, { field: 'sectionId' })
    let reject!: (e: unknown) => void
    vi.mocked(api.setIssueSection).mockReturnValue(new Promise((_, r) => (reject = r)))
    let pending!: Promise<unknown>
    act(() => {
      pending = result.current.setSection('shared', 'p-ops', 's-ops-2')
    })
    expect(result.current.issues.find((i) => i.id === 'shared')!.extraProjects[0].sectionId).toBe('s-ops-2')
    await act(async () => {
      reject(err)
      await expect(pending).rejects.toBe(err)
    })
    const back = result.current.issues.find((i) => i.id === 'shared')!
    expect(back.extraProjects[0].sectionId).toBe('s-ops-1')
    expect(back.sectionId).toBe('s-brk-1')
  })

  it('E37: an edit to an extra item swaps in the server copy and keeps its OPS section and rank', async () => {
    const { result } = await openOps()
    vi.mocked(api.updateIssue).mockResolvedValue({ ...shared, statusId: 'st-done', statusCategory: 'done' })
    await act(async () => {
      await result.current.updateIssue('shared', { statusId: 'st-done' })
    })
    const after = result.current.issues.find((i) => i.id === 'shared')!
    expect(after.statusId).toBe('st-done')
    expect(after.extraProjects).toEqual([extraInOps])
    expect(after.rank).toBe(shared.rank)
    expect(result.current.issues.map((i) => i.id)).toEqual(['own', 'shared', 'kid', 'grand'])
  })

  it('E40: moving an extra item to another project reloads the list when it stays here, with the new keys', async () => {
    const { result } = await openOps()
    const moved = { ...shared, projectId: 'p-thr', key: 'THR-1', extraProjects: [extraInOps] }
    vi.mocked(api.moveIssueToProject).mockResolvedValue({ issue: moved, movedIds: ['shared', 'kid', 'grand'] })
    vi.mocked(api.listIssues).mockResolvedValue([
      own,
      moved,
      { ...kid, projectId: 'p-thr', key: 'THR-2' },
      { ...grand, projectId: 'p-thr', key: 'THR-3' },
    ])
    await act(async () => {
      await result.current.moveToProject('shared', { projectId: 'p-thr' })
    })
    expect(api.listIssues).toHaveBeenCalledTimes(2)
    expect(result.current.issues.map((i) => i.key)).toEqual(['OPS-1', 'THR-1', 'THR-2', 'THR-3'])
  })

  it('E40: moving an item that is not in this project afterwards removes the moved ids', async () => {
    const { result } = await openOps([own, makeIssue({ id: 'solo', projectId: 'p-ops', number: 2, key: 'OPS-2' })])
    const moved = makeIssue({ id: 'solo', projectId: 'p-thr', key: 'THR-1' })
    vi.mocked(api.moveIssueToProject).mockResolvedValue({ issue: moved, movedIds: ['solo'] })
    await act(async () => {
      await result.current.moveToProject('solo', { projectId: 'p-thr' })
    })
    expect(result.current.issues.map((i) => i.id)).toEqual(['own'])
    expect(api.listIssues).toHaveBeenCalledTimes(1)
  })
})
