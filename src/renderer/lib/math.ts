import type { MarkedExtension } from 'marked'

/**
 * Math, in the delimiters GitHub accepts: `$…$` and `` $`…`$ `` in a line,
 * `$$…$$` and a ```math fence on their own.
 *
 * Parsing only leaves a placeholder holding the TeX as plain text, which is
 * what passes through the sanitizer. MathJax replaces it afterwards, and its
 * output has a sanitizer of its own in `mathjax.ts`.
 */

// One character of TeX: an escape pair, or anything that cannot end the formula.
// The alternatives never overlap, so an unclosed `$` cannot backtrack.
const INLINE_TICKED = /^\$`((?:[^`\n]|\n(?![ \t]*\n))+)`\$/
const INLINE_DISPLAY = /^\$\$((?:\\[^\n]|[^\\$\n]|\\?\n(?![ \t]*\n))+)\$\$/
// A dollar is a price unless it hugs the formula and nothing hugs it back.
const INLINE = /^\$(?![\s$])((?:\\[^\n]|[^\\$\n]|\\?\n(?![ \t]*\n))+)\$(?![\w$])/

// A blank line always ends it, so a stray `$$` cannot swallow the page.
const BLOCK =
  /^ {0,3}\$\$((?:\\[^\n]|[^\\$\n]|\$(?!\$)|\\?\n(?![ \t]*\n))+)\$\$[ \t]*(?:\n+|$)/

interface InlineMatch {
  raw: string
  tex: string
  display: boolean
}

function matchInline(src: string): InlineMatch | null {
  const ticked = INLINE_TICKED.exec(src)
  if (ticked) return { raw: ticked[0], tex: ticked[1], display: false }

  const display = INLINE_DISPLAY.exec(src)
  if (display) {
    return display[1].trim() ? { raw: display[0], tex: display[1], display: true } : null
  }

  const inline = INLINE.exec(src)
  if (!inline || /\s$/.test(inline[1])) return null
  return { raw: inline[0], tex: inline[1], display: false }
}

/** `a$b$` is not a formula, and neither is the second dollar of `\$$b$`. */
function canOpenAfter(previous: string): boolean {
  return !/[\p{L}\p{N}_$\\]$/u.test(previous)
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function placeholder(tex: string, display: boolean, block: boolean): string {
  const tag = block ? 'div' : 'span'
  const kind = display ? 'math-display' : 'math-inline'
  const body = escapeHtml(tex.trim())
  return `<${tag} class="${kind}">${body}</${tag}>${block ? '\n' : ''}`
}

/** Blanks out formulas, so a `*` or `_` inside one never pairs with one outside. */
function maskMath(src: string): string {
  let out = ''
  let at = 0
  while (at < src.length) {
    const next = src.indexOf('$', at)
    if (next < 0) break
    out += src.slice(at, next)
    const match = canOpenAfter(src.slice(0, next)) ? matchInline(src.slice(next)) : null
    out += match ? 'a'.repeat(match.raw.length) : '$'
    at = next + (match ? match.raw.length : 1)
  }
  return out + src.slice(at)
}

export const mathExtension: MarkedExtension = {
  hooks: { emStrongMask: maskMath },
  renderer: {
    code({ text, lang }) {
      return lang?.trim().split(/\s+/)[0] === 'math' ? placeholder(text, true, true) : false
    }
  },
  extensions: [
    {
      name: 'mathBlock',
      level: 'block',
      start: (src) => /^ {0,3}\$\$/m.exec(src)?.index,
      tokenizer(src) {
        const match = BLOCK.exec(src)
        if (!match || !match[1].trim()) return undefined
        return { type: 'mathBlock', raw: match[0], text: match[1] }
      },
      renderer: (token) => placeholder(token.text as string, true, true)
    },
    {
      name: 'mathInline',
      level: 'inline',
      start: (src) => {
        const index = src.indexOf('$')
        return index < 0 ? undefined : index
      },
      tokenizer(src, tokens) {
        if (src[0] !== '$' || !canOpenAfter(tokens.at(-1)?.raw ?? '')) return undefined
        const match = matchInline(src)
        if (!match) return undefined
        return { type: 'mathInline', raw: match.raw, text: match.tex, display: match.display }
      },
      renderer: (token) => placeholder(token.text as string, token.display as boolean, false)
    }
  ]
}

let mathjaxPromise: Promise<typeof import('./mathjax')> | null = null

/**
 * Swaps every placeholder for its formula. MathJax is loaded on the first
 * preview that has one, so a page without math never pays for it.
 */
export async function typesetMath(container: HTMLElement): Promise<void> {
  const pending = container.querySelectorAll<HTMLElement>(
    '.math-inline:not([data-math]), .math-display:not([data-math])'
  )
  if (pending.length === 0) return

  // Claimed before the first await, so an overlapping run does not see them.
  const formulas = [...pending].map((element) => {
    const tex = element.textContent ?? ''
    element.dataset.math = 'pending'
    return { element, tex, display: element.classList.contains('math-display') }
  })

  let typeset: Awaited<ReturnType<typeof import('./mathjax')['createTypesetter']>>
  try {
    mathjaxPromise ??= import('./mathjax')
    typeset = (await mathjaxPromise).createTypesetter()
  } catch (error) {
    // The TeX stays on the page, and the next preview tries again.
    mathjaxPromise = null
    for (const { element } of formulas) delete element.dataset.math
    console.error('MathJax could not be loaded', error)
    return
  }

  for (const { element, tex, display } of formulas) {
    try {
      const svg = await typeset(tex, display)
      element.replaceChildren(svg)
      element.setAttribute('role', 'img')
      element.setAttribute('aria-label', tex)
      element.dataset.math = 'done'
    } catch (error) {
      // MathJax throws a TexError, which has a message but is not an Error.
      const { message } = error as { message?: string }
      element.textContent = `${tex}\n${message ?? String(error)}`
      element.dataset.math = 'error'
    }
  }
}
