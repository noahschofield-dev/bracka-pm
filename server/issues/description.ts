// Turns what the client sends as a description into what is stored. HTML is sanitized with
// an allowlist, so nothing stored can run script when it's rendered.
import sanitizeHtml from 'sanitize-html'
import {
  DESCRIPTION_HTML_MAX,
  DESCRIPTION_TEXT_MAX,
  RICH_TEXT_DROP_WITH_CONTENT,
  RICH_TEXT_TAGS,
  RICH_TEXT_URL_SCHEMES,
  isSafeHref,
  type DescriptionFormat,
} from '../../shared/richText.ts'
import { IssueFieldError } from './fields.ts'

const LINK_REL = 'noopener noreferrer nofollow'

export function sanitizeDescriptionHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [...RICH_TEXT_TAGS],
    allowedAttributes: { a: ['href', 'title', 'target', 'rel'], ol: ['start'] },
    allowedSchemes: [...RICH_TEXT_URL_SCHEMES],
    allowedSchemesAppliedToAttributes: ['href'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    nonTextTags: [...RICH_TEXT_DROP_WITH_CONTENT],
    transformTags: {
      h1: 'h2',
      h5: 'h4',
      h6: 'h4',
      strike: 's',
      span: (tagName, attribs) => {
        const style = attribs.style ?? ''
        const decoration = /text-decoration[^;]*/i.exec(style)?.[0] ?? ''
        if (/line-through/i.test(decoration)) return { tagName: 's', attribs: {} }
        if (/underline/i.test(decoration)) return { tagName: 'u', attribs: {} }
        return { tagName, attribs: {} }
      },
      a: (tagName, attribs) => {
        // A link without a safe address becomes a span, which is discarded (its text stays).
        if (attribs.href === undefined || !isSafeHref(attribs.href)) return { tagName: 'span', attribs: {} }
        const next: Record<string, string> = { href: attribs.href.trim(), target: '_blank', rel: LINK_REL }
        if (attribs.title !== undefined) next.title = attribs.title
        return { tagName, attribs: next }
      },
    },
  })
}

function visibleText(html: string): string {
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, '')
    .replace(/\u00a0/g, '')
    .trim()
}

export interface NormalizedDescription {
  description: string | null
  descriptionFormat: DescriptionFormat
}

/**
 * Validates and cleans a description. Returns undefined when nothing was sent (no change).
 * Throws IssueFieldError for values that can't be stored.
 */
export function normalizeDescription(
  description: string | null | undefined,
  format: DescriptionFormat | undefined,
): NormalizedDescription | undefined {
  if (description === undefined) {
    if (format === undefined) return undefined
    throw new IssueFieldError('Send descriptionFormat together with description', 'descriptionFormat')
  }
  if (description === null) return { description: null, descriptionFormat: 'text' }

  if (format === 'html') {
    const clean = sanitizeDescriptionHtml(description)
    if (visibleText(clean) === '') return { description: null, descriptionFormat: 'text' }
    if (clean.length > DESCRIPTION_HTML_MAX) throw new IssueFieldError('Description is too long', 'description')
    return { description: clean, descriptionFormat: 'html' }
  }

  const text = description.trim()
  if (text === '') return { description: null, descriptionFormat: 'text' }
  if (text.length > DESCRIPTION_TEXT_MAX) {
    throw new IssueFieldError(`Description must be ${DESCRIPTION_TEXT_MAX} characters or fewer`, 'description')
  }
  return { description: text, descriptionFormat: 'text' }
}
