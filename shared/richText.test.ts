import { describe, expect, it } from 'vitest'
import { isSafeHref, textToHtml } from './richText.ts'

describe('isSafeHref', () => {
  it.each(['http://x.test', 'https://x.test', 'mailto:a@example.com', 'HTTPS://X.TEST', '  https://x.test', 'MailTo:a@b.test'])(
    'accepts %j',
    (h) => expect(isSafeHref(h)).toBe(true),
  )
  it.each(['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.test', '/path', 'relative', ''])(
    'rejects %j',
    (h) => expect(isSafeHref(h)).toBe(false),
  )
})

describe('textToHtml', () => {
  it('escapes & < > " and apostrophes', () => {
    expect(textToHtml(`<b>"a" & 'b'</b>`)).toBe('<p>&lt;b&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/b&gt;</p>')
  })
  it('splits blank lines into paragraphs and single newlines into br', () => {
    expect(textToHtml('one\ntwo\n\nthree')).toBe('<p>one<br>two</p><p>three</p>')
  })
  it('gives empty output for empty text', () => {
    expect(textToHtml('')).toBe('')
  })
})
