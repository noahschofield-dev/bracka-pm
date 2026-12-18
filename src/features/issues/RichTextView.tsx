import { createElement, type ReactNode } from 'react'
import { RICH_TEXT_DROP_WITH_CONTENT, RICH_TEXT_TAGS, isSafeHref } from '../../../shared/richText.ts'

const ALLOWED = new Set<string>(RICH_TEXT_TAGS)
const DROPPED = new Set<string>(RICH_TEXT_DROP_WITH_CONTENT)

function convert(node: Node, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent
  if (node.nodeType !== Node.ELEMENT_NODE) return null // comments and the rest
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  if (DROPPED.has(tag)) return null
  const children = Array.from(el.childNodes).map((child, i) => convert(child, `${key}.${i}`))
  if (!ALLOWED.has(tag)) return children // unwrap: keep the text, lose the element
  if (tag === 'br' || tag === 'hr') return createElement(tag, { key })

  const props: Record<string, string> = {}
  if (tag === 'a') {
    const href = el.getAttribute('href')
    if (href !== null && isSafeHref(href)) props.href = href.trim()
    props.target = '_blank'
    props.rel = 'noopener noreferrer nofollow'
  } else if (tag === 'ol') {
    const start = el.getAttribute('start')
    if (start !== null && /^\d+$/.test(start)) props.start = start
  }
  return createElement(tag, { key, ...props }, children)
}

/**
 * Shows an HTML description. The server already sanitizes it; this rebuilds only the allowed
 * elements as React elements (a second layer), and never uses innerHTML.
 */
export default function RichTextView({ html, className }: { html: string; className?: string }) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return <div className={className}>{Array.from(doc.body.childNodes).map((n, i) => convert(n, String(i)))}</div>
}
