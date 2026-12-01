// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown'
import { typesetMath } from './math'

function page(markdown: string): HTMLElement {
  const el = document.createElement('div')
  el.innerHTML = renderMarkdown(markdown)
  return el
}

const formulas = (markdown: string): string[] =>
  [...page(markdown).querySelectorAll('.math-inline, .math-display')].map(
    (el) => `${el.className.slice(5)}: ${el.textContent}`
  )

describe('math delimiters', () => {
  const finds: [string, string, string[]][] = [
    ['a formula in a line', 'so $x^2$ is', ['inline: x^2']],
    ['several in one line', '$a_1$ and $b_1$', ['inline: a_1', 'inline: b_1']],
    ['punctuation on both sides', '(x=$y$), done', ['inline: y']],
    ['the backticked form', 'so $`x^2`$ is', ['inline: x^2']],
    ['a display formula inside a line', 'so $$x^2$$ is', ['display: x^2']],
    ['a one-line block', '$$x^2$$', ['display: x^2']],
    ['a block over several lines', '$$\na\\\\\nb\n$$', ['display: a\\\\\nb']],
    ['a block interrupting a paragraph', 'text\n$$\nx\n$$\nmore', ['display: x']],
    ['a block inside a list item', '- item\n\n  $$\n  x\n  $$', ['display: x']],
    ['a math fence', '```math\nx^2\n```', ['display: x^2']],
    ['an escaped dollar inside', '$\\$5 + x$', ['inline: \\$5 + x']],
    ['math in a table cell', '| a |\n| --- |\n| $x$ |', ['inline: x']],
    ['math in a heading', '# On $x$', ['inline: x']],
    ['markup characters as plain TeX', '$a < b \\& c$', ['inline: a < b \\& c']]
  ]
  for (const [what, source, expected] of finds) {
    it(`finds ${what}`, () => expect(formulas(source)).toEqual(expected))
  }

  const ignores: [string, string][] = [
    ['prices', 'between $5 and $6 a month'],
    ['shell variables', 'set $HOME or $PATH first'],
    ['a dollar stuck to a word', 'US$5 and a$b$'],
    ['spaces inside the dollars', 'a $ b $ c'],
    ['escaped dollars', '\\$x\\$ and \\$$5'],
    ['inline code', '`$x$`'],
    ['a code block', '```sh\necho $A $B\n$$x$$\n```'],
    ['an empty pair', '$$ $$'],
    ['a block broken by a blank line', '$$\nx\n\ny\n$$']
  ]
  for (const [what, source] of ignores) {
    it(`ignores ${what}`, () => expect(formulas(source)).toEqual([]))
  }

  it('keeps emphasis and math out of each other', () => {
    const el = page('*see $a*b$ here* and $c_1 * d$ and _$e_1$_')
    expect([...el.querySelectorAll('em')].map((em) => em.textContent)).toEqual([
      'see a*b here',
      'e_1'
    ])
    expect(el.querySelectorAll('.math-inline')).toHaveLength(3)
  })

  it('never lets TeX reach the page as markup', () => {
    const el = page('$<img src=x onerror=alert(1)>$\n\n$$<script>x</script>$$')
    expect(el.querySelector('img, script')).toBeNull()
  })

  it('stays fast on a page of unclosed dollars', () => {
    const start = performance.now()
    renderMarkdown('a $x\\ '.repeat(3000))
    renderMarkdown('$$a\n'.repeat(1500))
    expect(performance.now() - start).toBeLessThan(3000)
  })
})

describe('typesetMath', () => {
  const typeset = async (markdown: string): Promise<HTMLElement> => {
    const el = page(markdown)
    await typesetMath(el)
    return el
  }

  it('draws formulas and keeps the TeX for screen readers', async () => {
    const el = await typeset('so $\\frac{a}{b}$ is\n\n$$\\int_0^1 x\\,dx$$')
    expect(el.querySelectorAll('[data-math="done"] svg path').length).toBeGreaterThan(3)
    expect(el.querySelector('.math-inline')?.getAttribute('aria-label')).toBe('\\frac{a}{b}')
    expect(el.querySelector('svg')?.getAttribute('style')).toContain('vertical-align')
  })

  const draws: [string, string][] = [
    ['matrices', '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}'],
    ['aligned equations', '\\begin{align} a &= b \\\\ c &= d \\end{align}'],
    ['cases', 'f(x) = \\begin{cases} 1 & x > 0 \\\\ 0 & x \\le 0 \\end{cases}'],
    ['glyphs from the on-demand files', '\\mathbb{R} \\mathcal{L} \\mathfrak{g} \\mathscr{F}'],
    ['accented text', '\\text{média é não}'],
    ['tags', 'x = 1 \\tag{1}'],
    ['colour', '\\color{red}{x}'],
    ['bra-kets and cancel', '\\braket{a|b} \\cancel{x} \\boldsymbol{\\alpha}']
  ]
  for (const [what, tex] of draws) {
    it(`draws ${what}`, async () => {
      const el = await typeset('```math\n' + tex + '\n```')
      expect(el.querySelector('.math-display')?.textContent).not.toMatch(/error|undefined/i)
      expect(el.querySelector('[data-math="done"] svg')).not.toBeNull()
    })
  }

  it('shows the error beside the TeX, and carries on', async () => {
    const el = await typeset('$\\nope$ then $x$')
    expect(el.querySelector('[data-math="error"]')?.textContent).toMatch(/\\nope\n.*Undefined/)
    expect(el.querySelector('[data-math="done"] svg')).not.toBeNull()
  })

  it('carries a macro down the page but not to the next one', async () => {
    const first = await typeset('$\\newcommand{\\half}{\\frac12} \\half$ and $\\half$')
    expect(first.querySelectorAll('[data-math="done"]')).toHaveLength(2)
    const second = await typeset('$\\half$')
    expect(second.querySelectorAll('[data-math="error"]')).toHaveLength(1)
  })

  it('leaves formulas already drawn alone', async () => {
    const el = await typeset('$x$')
    const svg = el.querySelector('svg')
    await typesetMath(el)
    expect(el.querySelector('svg')).toBe(svg)
  })

  // TeX is as untrusted as the markdown around it.
  const attacks: [string, string][] = [
    ['links', '\\href{javascript:alert(1)}{x}'],
    ['token links', '\\mmlToken{mi}[href="javascript:alert(1)"]{x}'],
    ['token styles', '\\mmlToken{mi}[style="position:fixed;background:url(http://x)"]{x}'],
    ['token classes and ids', '\\mmlToken{mi}[class="topbar" id="root"]{x}'],
    ['images', '\\mmlToken{mglyph}[src="http://x/a.png"]{}'],
    ['colours that name a URL', '\\mmlToken{mi}[mathcolor="url(http://x)"]{x}'],
    ['html commands', '\\style{position:fixed}{x} \\class{a}{x}'],
    ['markup in text', '\\text{<img src=x onerror=alert(1)>}']
  ]
  for (const [what, tex] of attacks) {
    it(`draws nothing dangerous from ${what}`, async () => {
      const el = await typeset('```math\n' + tex + '\n```')
      const inside = [...el.querySelectorAll('.math-display *')]
      for (const node of inside) {
        expect(node.tagName.toLowerCase()).toMatch(/^(svg|g|path|rect|line|ellipse|polygon|text)$/)
        for (const { name, value } of node.attributes) {
          expect(name).not.toMatch(/^(on|href|xlink:href|src|class|id$)/)
          if (name !== 'style') expect(value).not.toMatch(/url\(|javascript:/)
          else expect(value).toMatch(/^(\s*(vertical-align|min-width):\s*-?[\d.]+\w*;?)+$/)
        }
      }
    })
  }
})
