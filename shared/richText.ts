// Rich-text description rules shared by the server (sanitizing) and the frontend (rendering).
// Keep this file free of runtime dependencies.

export const DESCRIPTION_FORMATS = ['text', 'html'] as const
export type DescriptionFormat = (typeof DESCRIPTION_FORMATS)[number]

export const RICH_TEXT_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'a', 'hr',
] as const

/** Tags removed together with their content. */
export const RICH_TEXT_DROP_WITH_CONTENT = [
  'script', 'style', 'textarea', 'option', 'noscript', 'iframe', 'object', 'embed',
  'template', 'svg', 'math', 'title',
] as const

export const RICH_TEXT_URL_SCHEMES = ['http', 'https', 'mailto'] as const

export const DESCRIPTION_TEXT_MAX = 5000
export const DESCRIPTION_HTML_MAX = 50_000
export const DESCRIPTION_INPUT_MAX = 100_000

/** True only for http:, https: and mailto: links. Relative and protocol-relative URLs are false. */
export function isSafeHref(href: string): boolean {
  return /^(https?|mailto):/i.test(href.trim())
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** Turns plain text into HTML (to open an old text description in the editor). */
export function textToHtml(text: string): string {
  const escape = (s: string) => s.replace(/[&<>"']/g, (ch) => ESCAPES[ch])
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .filter((block) => block.trim() !== '')
    .map((block) => `<p>${escape(block).replace(/\n/g, '<br>')}</p>`)
    .join('')
}
