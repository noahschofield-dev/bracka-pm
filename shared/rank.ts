// Fractional rank keys, ported from the public-domain (CC0) rocicorp "fractional-indexing"
// algorithm. A key is an integer part followed by a fraction part. Keys compare by plain
// code-unit order (JS `<`, SQL `COLLATE "C"`). Never use localeCompare on them.
// Keep this file free of runtime dependencies so both sides can import it.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const ZERO = DIGITS[0]
const SMALLEST_INTEGER = 'A' + ZERO.repeat(26)

/** The rank of the first item in an empty list. */
export const RANK_START = 'a0'

/** Plain code-unit comparison, the same order as SQL `COLLATE "C"`. */
export function compareRanks(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function integerLength(head: string): number | null {
  if (head >= 'a' && head <= 'z') return head.charCodeAt(0) - 'a'.charCodeAt(0) + 2
  if (head >= 'A' && head <= 'Z') return 'Z'.charCodeAt(0) - head.charCodeAt(0) + 2
  return null
}

function integerPart(key: string): string {
  const len = key.length > 0 ? integerLength(key[0]) : null
  if (len === null || len > key.length) throw new Error('Invalid rank')
  return key.slice(0, len)
}

function assertValid(key: string): void {
  if (key === SMALLEST_INTEGER) throw new Error('Invalid rank')
  const int = integerPart(key)
  const fraction = key.slice(int.length)
  if (fraction.endsWith(ZERO)) throw new Error('Invalid rank')
  for (const ch of key) if (!DIGITS.includes(ch)) throw new Error('Invalid rank')
}

/** True when `key` is a well-formed rank key. */
export function isValidRank(key: string): boolean {
  try {
    assertValid(key)
    return true
  } catch {
    return false
  }
}

function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    let n = 0
    while ((a[n] ?? ZERO) === b[n]) n++
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n))
  }
  const digitA = a ? DIGITS.indexOf(a[0]) : 0
  const digitB = b !== null ? DIGITS.indexOf(b[0]) : DIGITS.length
  if (digitB - digitA > 1) return DIGITS[Math.round(0.5 * (digitA + digitB))]
  if (b !== null && b.length > 1) return b.slice(0, 1)
  return DIGITS[digitA] + midpoint(a.slice(1), null)
}

function incrementInteger(x: string): string | null {
  const [head, ...digs] = x.split('')
  let carry = true
  for (let i = digs.length - 1; carry && i >= 0; i--) {
    const d = DIGITS.indexOf(digs[i]) + 1
    if (d === DIGITS.length) {
      digs[i] = ZERO
    } else {
      digs[i] = DIGITS[d]
      carry = false
    }
  }
  if (carry) {
    if (head === 'Z') return 'a' + ZERO
    if (head === 'z') return null
    const h = String.fromCharCode(head.charCodeAt(0) + 1)
    if (h > 'a') digs.push(ZERO)
    else digs.pop()
    return h + digs.join('')
  }
  return head + digs.join('')
}

function decrementInteger(x: string): string | null {
  const last = DIGITS[DIGITS.length - 1]
  const [head, ...digs] = x.split('')
  let borrow = true
  for (let i = digs.length - 1; borrow && i >= 0; i--) {
    const d = DIGITS.indexOf(digs[i]) - 1
    if (d === -1) {
      digs[i] = last
    } else {
      digs[i] = DIGITS[d]
      borrow = false
    }
  }
  if (borrow) {
    if (head === 'a') return 'Z' + last
    if (head === 'A') return null
    const h = String.fromCharCode(head.charCodeAt(0) - 1)
    if (h < 'Z') digs.push(last)
    else digs.pop()
    return h + digs.join('')
  }
  return head + digs.join('')
}

/**
 * A key strictly between `a` and `b`. `null` means an open end: `rankBetween(last, null)`
 * appends, `rankBetween(null, first)` prepends. Throws `Error('Invalid rank')` on malformed
 * input and `Error('Ranks out of order')` when `a >= b`.
 */
export function rankBetween(a: string | null, b: string | null): string {
  if (a !== null) assertValid(a)
  if (b !== null) assertValid(b)
  if (a !== null && b !== null && a >= b) throw new Error('Ranks out of order')

  if (a === null) {
    if (b === null) return RANK_START
    const ib = integerPart(b)
    const fb = b.slice(ib.length)
    if (ib === SMALLEST_INTEGER) return ib + midpoint('', fb)
    if (ib < b) return ib
    const res = decrementInteger(ib)
    if (res === null) throw new Error('Invalid rank')
    return res
  }

  const ia = integerPart(a)
  const fa = a.slice(ia.length)
  if (b === null) {
    const i = incrementInteger(ia)
    return i === null ? ia + midpoint(fa, null) : i
  }

  const ib = integerPart(b)
  const fb = b.slice(ib.length)
  if (ia === ib) return ia + midpoint(fa, fb)
  const i = incrementInteger(ia)
  if (i === null) throw new Error('Invalid rank')
  if (i < b) return i
  return ia + midpoint(fa, null)
}
