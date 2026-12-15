import { RULE_DOCS_BASE_URL } from '../constants.js'
import { getGlobalReferences } from '../utils/get-global-references.js'
import { isBrowserGuarded } from '../utils/is-browser-guarded.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const BROWSER_GLOBALS = new Set([
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'navigator',
  'location',
  'history',
  'screen',
  'customElements',
  'HTMLElement',
  'matchMedia',
  'requestAnimationFrame',
  'cancelAnimationFrame'
])

export default createRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow unguarded browser globals in Astro frontmatter',
      category: 'best-practices',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-browser-globals-in-frontmatter`
    },
    messages: {
      browserGlobal:
        'Astro frontmatter runs on the server. Move browser access to {{name}} into a client-side <script> or hydrated component.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    const references = getGlobalReferences(context.sourceCode, BROWSER_GLOBALS)
    if (!references.size) return {}

    return {
      Identifier(node) {
        if (!references.has(node)) return
        if (node.parent.type === 'UnaryExpression' && node.parent.operator === 'typeof') return
        if (isBrowserGuarded(node)) return

        context.report({ node, messageId: 'browserGlobal', data: { name: node.name } })
      }
    }
  }
})
