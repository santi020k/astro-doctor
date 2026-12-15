import { RULE_DOCS_BASE_URL } from '../constants.js'
import { findNavigationListeners } from '../utils/find-navigation-listeners.js'
import { getStaticJsxAttributeValue } from '../utils/get-static-jsx-attribute-value.js'
import { isJsxOpeningElement } from '../utils/is-jsx-opening-element.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const SCRIPT_TYPES = new Set([
  '',
  'module',
  'text/javascript',
  'application/javascript',
  'text/ecmascript',
  'application/ecmascript'
])

export default createRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Avoid accumulating document and window listeners on each Astro navigation',
      category: 'best-practices',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-duplicate-navigation-listeners`
    },
    messages: {
      duplicateListener:
        'A new {{event}} listener can accumulate on {{target}} after navigation. Register it once in a bundled script or remove it before the next page swap.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    return {
      JSXOpeningElement(node: unknown) {
        if (!isJsxOpeningElement(node) || node.name.type !== 'JSXIdentifier' || node.name.name !== 'script') return

        let reruns = false

        for (const attribute of node.attributes) {
          if (attribute.type === 'JSXSpreadAttribute' || attribute.name.type !== 'JSXIdentifier') continue
          if (attribute.name.name === 'src') return
          if (attribute.name.name === 'data-astro-rerun') reruns = true
          if (attribute.name.name !== 'type') continue

          const value = getStaticJsxAttributeValue(attribute.value)
          if (typeof value !== 'string' || !SCRIPT_TYPES.has(value.trim().toLowerCase())) return
        }

        for (const child of node.parent?.children ?? []) {
          if (child.type !== 'AstroRawText') continue

          const [start, end] = child.range
          const script = context.sourceCode.text.slice(start, end)

          for (const { target, event, position } of findNavigationListeners(script, reruns)) {
            context.report({
              loc: context.sourceCode.getLocFromIndex(start + position),
              messageId: 'duplicateListener',
              data: { target, event }
            })
          }
        }
      }
    }
  }
})
