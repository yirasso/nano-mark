import DOMPurify from 'dompurify'
import { mathjax } from '@mathjax/src/js/mathjax.js'
import { TeX } from '@mathjax/src/js/input/tex.js'
import { SVG } from '@mathjax/src/js/output/svg.js'
import { browserAdaptor } from '@mathjax/src/js/adaptors/browserAdaptor.js'
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js'
import type { MmlNode } from '@mathjax/src/js/core/MmlTree/MmlNode.js'
import '@mathjax/src/js/input/tex/base/BaseConfiguration.js'
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js'
import '@mathjax/src/js/input/tex/amscd/AmsCdConfiguration.js'
import '@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'
import '@mathjax/src/js/input/tex/braket/BraketConfiguration.js'
import '@mathjax/src/js/input/tex/cancel/CancelConfiguration.js'
import '@mathjax/src/js/input/tex/cases/CasesConfiguration.js'
import '@mathjax/src/js/input/tex/centernot/CenternotConfiguration.js'
import '@mathjax/src/js/input/tex/color/ColorConfiguration.js'
import '@mathjax/src/js/input/tex/enclose/EncloseConfiguration.js'
import '@mathjax/src/js/input/tex/extpfeil/ExtpfeilConfiguration.js'
import '@mathjax/src/js/input/tex/gensymb/GensymbConfiguration.js'
import '@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js'
import '@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js'
import '@mathjax/src/js/input/tex/textcomp/TextcompConfiguration.js'
import '@mathjax/src/js/input/tex/upgreek/UpgreekConfiguration.js'

// Left out on purpose: `html`, `bbox`, `unicode` and `texhtml` exist to put
// links, styles and markup in the page, and `require` and `autoload` to fetch.
const PACKAGES = [
  'base',
  'ams',
  'amscd',
  'boldsymbol',
  'braket',
  'cancel',
  'cases',
  'centernot',
  'color',
  'enclose',
  'extpfeil',
  'gensymb',
  'mathtools',
  'newcommand',
  'textcomp',
  'upgreek'
]

// The rarer glyphs come in files of their own, bundled here and read on demand.
const glyphFiles = import.meta.glob(
  '../../../node_modules/@mathjax/mathjax-newcm-font/mjs/svg/dynamic/*.js'
)
const glyphsByName = new Map(
  Object.entries(glyphFiles).map(([path, load]) => [path.slice(path.lastIndexOf('/') + 1), load])
)

mathjax.asyncLoad = (name: string): Promise<unknown> => {
  const load = glyphsByName.get(name.slice(name.lastIndexOf('/') + 1))
  return load ? load() : Promise.reject(new Error(`No glyph file ${name}`))
}

/**
 * Even `base` lets TeX set attributes and load images, through `\mmlToken`. So
 * only shapes and text come out of here, and no attribute that can name a URL.
 */
const purifier = DOMPurify(window)

const TAGS = ['svg', 'g', 'path', 'rect', 'line', 'ellipse', 'polygon', 'text', '#text']

// prettier-ignore
const ATTRIBUTES = [
  'xmlns', 'viewBox', 'preserveAspectRatio', 'width', 'height', 'x', 'y', 'dx', 'dy',
  'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'rx', 'ry', 'd', 'points', 'transform', 'style',
  'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'text-anchor',
  'font-size', 'font-style', 'font-weight', 'data-line', 'data-frame'
]

// The two properties MathJax sits a formula on the baseline with.
const SAFE_STYLE = /^\s*(vertical-align|min-width)\s*:\s*(-?[\d.]+(?:ex|em|px)?)\s*$/

purifier.addHook('uponSanitizeAttribute', (_node, data) => {
  if (data.attrName === 'style') {
    data.attrValue = data.attrValue
      .split(';')
      .filter((rule) => SAFE_STYLE.test(rule))
      .join(';')
    if (!data.attrValue) data.keepAttr = false
  } else if (/url\s*\(/i.test(data.attrValue)) {
    data.keepAttr = false
  }
})

export function sanitizeSvg(markup: string): DocumentFragment {
  return purifier.sanitize(markup, {
    // Not a profile: DOMPurify lets a profile override the lists.
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: ATTRIBUTES,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true
  })
}

const adaptor = browserAdaptor()
RegisterHTMLHandler(adaptor)

const output = new SVG({ fontCache: 'none', linebreaks: { inline: false } })

/**
 * One per page: macros carry from a formula to the next within it,
 * and are gone when the page is rendered again.
 */
export function createTypesetter(): (tex: string, display: boolean) => Promise<DocumentFragment> {
  const input = new TeX({
    packages: PACKAGES,
    // An error is the caller's to show, not a formula to draw.
    formatError: (_jax: unknown, error: Error) => {
      throw error
    }
  })
  // Before anything is drawn, because an image starts loading when it is created.
  input.postFilters.add((...args: unknown[]) => {
    const { data } = args[0] as { data: { root: MmlNode } }
    data.root.walkTree((node: MmlNode) => {
      if (node.isKind('mglyph')) throw new Error('Images are not allowed in math')
      for (const name of ['href', 'src', 'style', 'class', 'id']) {
        if (node.attributes?.hasExplicit(name)) node.attributes.unset(name)
      }
    })
  })
  const page = mathjax.document(document, { InputJax: input, OutputJax: output })

  return async (tex, display) => {
    const node = (await page.convertPromise(tex, { display })) as HTMLElement
    return sanitizeSvg(node.innerHTML)
  }
}
