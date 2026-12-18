import { describe, expect, it } from 'vitest'
import { compareRanks, isValidRank, RANK_START, rankBetween } from './rank.ts'

// Deterministic PRNG (mulberry32).
function prng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('rankBetween', () => {
  it('returns a0 when both ends are open', () => {
    expect(rankBetween(null, null)).toBe('a0')
    expect(RANK_START).toBe('a0')
  })

  it('keeps strictly-between, valid keys over 3000 random inserts', () => {
    const rand = prng(42)
    const keys: string[] = []
    for (let i = 0; i < 3000; i++) {
      const at = Math.floor(rand() * (keys.length + 1))
      const a = at === 0 ? null : keys[at - 1]
      const b = at === keys.length ? null : keys[at]
      const key = rankBetween(a, b)
      expect(isValidRank(key)).toBe(true)
      if (a !== null) expect(key > a).toBe(true)
      if (b !== null) expect(key < b).toBe(true)
      keys.splice(at, 0, key)
    }
    expect(keys).toEqual([...keys].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)))
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('repeated append (1000x) keeps keys short', () => {
    let key: string | null = null
    for (let i = 0; i < 1000; i++) {
      const next = rankBetween(key, null)
      if (key !== null) expect(next > key).toBe(true)
      expect(next.length).toBeLessThanOrEqual(5)
      key = next
    }
  })

  it('repeated prepend works', () => {
    let key: string | null = null
    for (let i = 0; i < 1000; i++) {
      const next = rankBetween(null, key)
      if (key !== null) expect(next < key).toBe(true)
      expect(isValidRank(next)).toBe(true)
      key = next
    }
  })

  it('throws on a >= b and on invalid keys', () => {
    expect(() => rankBetween('a1', 'a0')).toThrow('Ranks out of order')
    expect(() => rankBetween('a1', 'a1')).toThrow('Ranks out of order')
    expect(() => rankBetween('a10', null)).toThrow('Invalid rank') // trailing 0 in fraction
    expect(() => rankBetween('!1', null)).toThrow('Invalid rank') // bad head
    expect(() => rankBetween('A' + '0'.repeat(26), null)).toThrow('Invalid rank')
    expect(() => rankBetween(null, '')).toThrow('Invalid rank')
  })

  it('the migration format a0 + 10 digits + V is valid and ordered', () => {
    const keys = [1, 2, 9, 10, 99, 100, 12345].map((n) => `a0${String(n).padStart(10, '0')}V`)
    for (const key of keys) expect(isValidRank(key)).toBe(true)
    expect(keys).toEqual([...keys].sort())
    // New issues append after the migration's keys.
    const after = rankBetween(keys[keys.length - 1], null)
    expect(after > keys[keys.length - 1]).toBe(true)
    expect(after.length).toBeLessThanOrEqual(3)
  })
})

describe('compareRanks / isValidRank', () => {
  it('compareRanks uses code-unit order (uppercase before lowercase)', () => {
    expect(compareRanks('a0V', 'a0a')).toBeLessThan(0)
    expect(compareRanks('a0a', 'a0V')).toBeGreaterThan(0)
    expect(compareRanks('a1', 'a1')).toBe(0)
    expect(['a0b', 'a0V', 'a0a'].sort(compareRanks)).toEqual(['a0V', 'a0a', 'a0b'])
  })

  it('isValidRank rejects malformed keys', () => {
    expect(isValidRank('a0')).toBe(true)
    expect(isValidRank('a0V')).toBe(true)
    expect(isValidRank('')).toBe(false)
    expect(isValidRank('a')).toBe(false)
    expect(isValidRank('a00')).toBe(false)
    expect(isValidRank('a0 ')).toBe(false)
  })
})
