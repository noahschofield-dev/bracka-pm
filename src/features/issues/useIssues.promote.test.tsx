// promoteIssue in useIssues (Phase 3 of "Flexible hierarchy"): not optimistic, swaps in the server copy.
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import { makeIssue } from '../../test/fixtures'
import * as api from './api'
import { useIssues } from './useIssues'

vi.mock('./api')

const epic = makeIssue({ id: 'epic', number: 1, typeId: 't-epic' })
const story = makeIssue({ id: 'story', number: 2, typeId: 't-story', parentId: 'epic' })
const sub = makeIssue({ id: 'sub', number: 3, typeId: 't-sub', parentId: 'story' })

async function loaded() {
  vi.mocked(api.listIssues).mockResolvedValue([epic, story, sub])
  const hook = renderHook(() => useIssues('p-brk'))
  await waitFor(() => expect(hook.result.current.loading).toBe(false))
  return hook
}

beforeEach(() => vi.resetAllMocks())

describe('useIssues: promoteIssue', () => {
  it('sends the body, swaps in the server copy (new parent, new type) and returns it', async () => {
    const { result } = await loaded()
    const saved = { ...sub, parentId: 'epic', typeId: 't-story', rank: 'a9', updatedAt: 'later' }
    vi.mocked(api.promoteIssue).mockResolvedValue(saved)
    let returned: unknown
    await act(async () => {
      returned = await result.current.promoteIssue('sub', { typeId: 't-story' })
    })
    expect(api.promoteIssue).toHaveBeenCalledWith('sub', { typeId: 't-story' })
    expect(returned).toEqual(saved)
    expect(result.current.issues.find((i) => i.id === 'sub')).toEqual(saved)
    expect(result.current.issues.find((i) => i.id === 'story')).toEqual(story)
  })

  it('is not optimistic: nothing changes until the reply arrives', async () => {
    const { result } = await loaded()
    let resolve!: (i: typeof sub) => void
    vi.mocked(api.promoteIssue).mockReturnValue(new Promise((r) => (resolve = r)))
    let pending!: Promise<unknown>
    act(() => {
      pending = result.current.promoteIssue('sub', {})
    })
    expect(result.current.issues.find((i) => i.id === 'sub')!.parentId).toBe('story')
    await act(async () => {
      resolve({ ...sub, parentId: 'epic' })
      await pending
    })
    expect(result.current.issues.find((i) => i.id === 'sub')!.parentId).toBe('epic')
  })

  it('on failure the state is unchanged and the error is rethrown', async () => {
    const { result } = await loaded()
    const err = new ApiError('Nope', 400)
    vi.mocked(api.promoteIssue).mockRejectedValue(err)
    await act(async () => {
      await expect(result.current.promoteIssue('sub', {})).rejects.toBe(err)
    })
    expect(result.current.issues).toEqual([epic, story, sub])
  })

  it('moveIssue with typeId swaps in the server copy too', async () => {
    const { result } = await loaded()
    const saved = { ...story, parentId: null, typeId: 't-epic' }
    vi.mocked(api.moveIssue).mockResolvedValue(saved)
    await act(async () => {
      await result.current.moveIssue('story', { parentId: null, typeId: 't-epic' })
    })
    expect(api.moveIssue).toHaveBeenCalledWith('story', { parentId: null, typeId: 't-epic' })
    expect(result.current.issues.find((i) => i.id === 'story')).toEqual(saved)
  })
})
