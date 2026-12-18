import { render, screen } from '@testing-library/react'
import source from './RichTextView.tsx?raw'
import { describe, expect, it } from 'vitest'
import RichTextView from './RichTextView'

const hostile =
  '<p>ok</p><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">bad</a><a href="https://x.test">good</a>'

describe('RichTextView', () => {
  it('E49: renders safe content and drops script, img and unsafe hrefs', () => {
    const { container } = render(<RichTextView html={hostile} />)
    expect(screen.getByText('ok')).toBeInTheDocument()
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.innerHTML).not.toContain('onerror')
    const bad = screen.getByText('bad')
    expect(bad.tagName).toBe('A')
    expect(bad).not.toHaveAttribute('href')
    const good = screen.getByText('good')
    expect(good).toHaveAttribute('href', 'https://x.test')
    expect(good).toHaveAttribute('target', '_blank')
    expect(good).toHaveAttribute('rel', 'noopener noreferrer nofollow')
  })

  it('E49: the source never uses dangerouslySetInnerHTML', () => {
    expect(source).not.toMatch(/dangerouslySetInnerHTML\s*[=:{]/)
    expect(source).not.toMatch(/\.innerHTML\s*=/)
  })

  it('strips attributes (style, class, onclick) from allowed tags', () => {
    const { container } = render(<RichTextView html='<p style="color:red" class="x" onclick="y()">t</p>' />)
    expect(container.querySelector('p')!.getAttributeNames()).toEqual([])
  })

  it('unwraps unknown elements and drops dropped-with-content tags', () => {
    const { container } = render(
      <RichTextView html="<table><tr><td>cell</td></tr></table><style>.a{}</style><svg><title>t</title></svg>" />,
    )
    expect(container).toHaveTextContent('cell')
    expect(container.querySelector('table, style, svg')).toBeNull()
    expect(container).not.toHaveTextContent('.a{}')
  })

  it('keeps ol start only when numeric', () => {
    const { container } = render(<RichTextView html='<ol start="3"><li>a</li></ol><ol start="x"><li>b</li></ol>' />)
    const ols = container.querySelectorAll('ol')
    expect(ols[0]).toHaveAttribute('start', '3')
    expect(ols[1]).not.toHaveAttribute('start')
  })

  it('keeps formatting tags', () => {
    const { container } = render(<RichTextView html="<h2>H</h2><ul><li><em>i</em></li></ul><hr><blockquote>q</blockquote>" />)
    expect(container.querySelector('h2')).toHaveTextContent('H')
    expect(container.querySelector('li em')).toBeInTheDocument()
    expect(container.querySelector('hr')).toBeInTheDocument()
    expect(container.querySelector('blockquote')).toBeInTheDocument()
  })
})
