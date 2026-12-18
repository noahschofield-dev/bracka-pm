import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { makeStore } from '../../test/listHelpers'
import { useListStore, type ListStore } from './listStore'

function Reader({ store, onRender }: { store: ListStore; onRender: () => void }) {
  const count = useListStore(store, (s) => s.selectedIds.size)
  onRender()
  return <p>count {count}</p>
}

describe('listStore', () => {
  it('set notifies subscribers, and unsubscribe stops it', () => {
    const { store } = makeStore([])
    const listener = vi.fn()
    const off = store.subscribe(listener)
    store.set({ moving: true })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.get().moving).toBe(true)
    off()
    store.set({ moving: false })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('set with an identical value does not notify', () => {
    const { store } = makeStore([])
    const listener = vi.fn()
    store.subscribe(listener)
    store.set({ moving: false, sortActive: false })
    expect(listener).not.toHaveBeenCalled()
  })

  it('useListStore re-renders only when the selected value changes', () => {
    const { store } = makeStore([])
    const onRender = vi.fn()
    render(<Reader store={store} onRender={onRender} />)
    expect(screen.getByText('count 0')).toBeInTheDocument()
    const rendersBefore = onRender.mock.calls.length
    act(() => store.set({ moving: true }))
    expect(onRender.mock.calls.length).toBe(rendersBefore)
    act(() => store.set({ selectedIds: new Set(['a', 'b']) }))
    expect(screen.getByText('count 2')).toBeInTheDocument()
    expect(onRender.mock.calls.length).toBeGreaterThan(rendersBefore)
  })
})
