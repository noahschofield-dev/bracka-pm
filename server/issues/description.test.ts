import { afterAll, describe, expect, it } from 'vitest'
import { closeDatabase } from '../test/helpers.ts'
import { normalizeDescription, sanitizeDescriptionHtml } from './description.ts'

afterAll(closeDatabase)

const clean = sanitizeDescriptionHtml

describe('E19-E20: sanitizeDescriptionHtml', () => {
  it('E19: strips script, handlers, javascript: and img but keeps the text', () => {
    const out = clean(
      '<script>alert(1)</script><p onclick="x()">Hi <a href="javascript:alert(1)">x</a><img src=x onerror=alert(1)></p>',
    )
    expect(out).not.toMatch(/<script|onclick|onerror|javascript:|<img|alert\(1\)/)
    expect(out).toContain('<p>Hi')
  })

  it('E20: links get target and rel', () => {
    const out = clean('<a href="https://x.test">go</a>')
    expect(out).toContain('href="https://x.test"')
    expect(out).toContain('target="_blank"')
    expect(out).toContain('rel="noopener noreferrer nofollow"')
  })

  it.each([
    ['data:text/html,<b>x</b>'],
    ['vbscript:msgbox(1)'],
    ['//evil.test'],
    [' JaVaScRiPt:alert(1)'],
  ])('E20: removes href %s', (href) => {
    const out = clean(`<a href="${href.replace(/"/g, '&quot;')}">t</a>`)
    expect(out).not.toMatch(/href/i)
    expect(out).toContain('t')
  })

  it('E20: removes style, class and id from every tag', () => {
    const out = clean('<p style="color:red" class="a" id="b">x</p><strong style="x" class="y">y</strong>')
    expect(out).not.toMatch(/style|class|id=/)
    expect(out).toContain('x')
  })

  it.each([
    ['<iframe src="https://x.test">inner-iframe</iframe>ok', 'inner-iframe'],
    ['<svg><script>inner-svg</script></svg>ok', 'inner-svg'],
    ['<style>.a{} inner-style</style>ok', 'inner-style'],
    ['<math><mi>inner-math</mi></math>ok', 'inner-math'],
  ])('E20: drops %s with its content', (html, content) => {
    const out = clean(html)
    expect(out).not.toContain(content)
    expect(out).toContain('ok')
  })

  it('E20: h1 becomes h2', () => {
    expect(clean('<h1>T</h1>')).toBe('<h2>T</h2>')
  })

  it('E20: line-through span becomes s and underline span becomes u', () => {
    expect(clean('<span style="text-decoration: line-through">a</span>')).toBe('<s>a</s>')
    expect(clean('<span style="text-decoration: underline">a</span>')).toBe('<u>a</u>')
  })

  it('E20: table keeps the text, no table tags', () => {
    const out = clean('<table><tr><td>x</td></tr></table>')
    expect(out).toContain('x')
    expect(out).not.toMatch(/<t(able|r|d)/)
  })

  it('E20: ol keeps start', () => {
    expect(clean('<ol start="3"><li>a</li></ol>')).toContain('<ol start="3">')
  })
})

describe('E18, E21-E23: normalizeDescription', () => {
  it('E18: text is stored literally', () => {
    expect(normalizeDescription('<b>hi</b>', undefined)).toEqual({ description: '<b>hi</b>', descriptionFormat: 'text' })
  })

  it('no description and no format means no change', () => {
    expect(normalizeDescription(undefined, undefined)).toBeUndefined()
  })

  it.each(['<p><br></p>', '<p>&nbsp;</p>', '<p>\u00a0</p>'])('E21: %j becomes null text', (html) => {
    expect(normalizeDescription(html, 'html')).toEqual({ description: null, descriptionFormat: 'text' })
  })

  it('E22: text over 5000 characters is refused', () => {
    expect(() => normalizeDescription('a'.repeat(5001), 'text')).toThrow('Description must be 5000 characters or fewer')
    expect(normalizeDescription('a'.repeat(5000), 'text')?.description).toHaveLength(5000)
  })

  it('E22: html over 50,000 after sanitizing is refused', () => {
    expect(() => normalizeDescription(`<p>${'a'.repeat(50_001)}</p>`, 'html')).toThrow('Description is too long')
  })

  it('E23: format without description is refused with the field', () => {
    try {
      normalizeDescription(undefined, 'html')
      expect.unreachable()
    } catch (err) {
      expect((err as Error).message).toBe('Send descriptionFormat together with description')
      expect((err as { field?: string }).field).toBe('descriptionFormat')
    }
  })

  it('E23: null clears to text', () => {
    expect(normalizeDescription(null, undefined)).toEqual({ description: null, descriptionFormat: 'text' })
  })
})
