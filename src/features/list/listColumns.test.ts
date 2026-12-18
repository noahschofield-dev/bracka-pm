import { describe, expect, it } from 'vitest'
import {
  DEFAULT_COLUMN_STATE,
  LIST_COLUMN_IDS,
  moveColumn,
  normalizeColumnState,
  setColumnVisible,
  setColumnWidth,
  visibleColumnIds,
} from './listColumns'

describe('normalizeColumnState', () => {
  it('E75: drops unknown ids and duplicates, never hides summary, clamps widths, drops bad widths', () => {
    const state = normalizeColumnState({
      order: ['summary', 'bogus', 'key', 'key'],
      hidden: ['summary', 'labels'],
      widths: { summary: 50, key: 'x', dueDate: 9000 },
    })
    expect(state.order.slice(0, 2)).toEqual(['summary', 'key'])
    expect(state.order).toHaveLength(LIST_COLUMN_IDS.length)
    expect(new Set(state.order).size).toBe(LIST_COLUMN_IDS.length)
    // The rest follow in default order.
    expect(state.order.slice(2)).toEqual(LIST_COLUMN_IDS.filter((id) => id !== 'summary' && id !== 'key'))
    expect(state.hidden).toContain('labels')
    expect(state.hidden).not.toContain('summary')
    expect(state.widths.summary).toBe(200)
    expect(state.widths.key).toBeUndefined()
    expect(state.widths.dueDate).toBe(800)
  })

  it.each([null, 'text', {}, [], 5])('E75: %j gives the defaults', (raw) => {
    const state = normalizeColumnState(raw)
    expect(state.order).toEqual([...LIST_COLUMN_IDS])
    expect([...state.hidden].sort()).toEqual(['createdAt', 'labels', 'updatedAt'])
    expect(state.widths).toEqual({})
  })

  it('default visible columns are the spec defaults in order', () => {
    expect(visibleColumnIds(DEFAULT_COLUMN_STATE)).toEqual([
      'key', 'type', 'summary', 'status', 'assignee', 'priority', 'startDate', 'dueDate', 'estimate', 'progress',
    ])
  })
})

describe('column changes', () => {
  it('E76: moveColumn is unchanged at either end', () => {
    const s = normalizeColumnState({})
    expect(moveColumn(s, 'key', -1)).toEqual(s)
    const visible = visibleColumnIds(s)
    const lastVisible = visible[visible.length - 1]
    expect(moveColumn(s, lastVisible, 1)).toEqual(s)
  })

  it('E76: moveColumn skips hidden neighbours', () => {
    const s = normalizeColumnState({ order: ['key', 'type', 'summary'], hidden: ['type'] })
    const moved = moveColumn(s, 'summary', -1)
    expect(visibleColumnIds(moved).slice(0, 2)).toEqual(['summary', 'key'])
    expect(moved.order.indexOf('summary')).toBe(0)
    expect(moved.order.slice(0, 3)).toEqual(['summary', 'type', 'key'])
  })

  it('E76: hiding summary leaves the state unchanged; other columns can be hidden and shown', () => {
    const s = normalizeColumnState({})
    expect(setColumnVisible(s, 'summary', false)).toEqual(s)
    const hidden = setColumnVisible(s, 'dueDate', false)
    expect(visibleColumnIds(hidden)).not.toContain('dueDate')
    expect(visibleColumnIds(setColumnVisible(hidden, 'dueDate', true))).toContain('dueDate')
  })

  it('setColumnWidth clamps and ignores non-finite values', () => {
    const s = normalizeColumnState({})
    expect(setColumnWidth(s, 'key', 10).widths.key).toBe(80)
    expect(setColumnWidth(s, 'key', 5000).widths.key).toBe(800)
    expect(setColumnWidth(s, 'key', NaN)).toEqual(s)
  })
})
