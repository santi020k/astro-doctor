import { RULE_DOCS_BASE_URL } from '../constants.js'
import type { AstroAttributeNode } from '../utils/astro-ast.js'
import { forEachAstroAttribute, reportAstroNode } from '../utils/astro-ast.js'
import { getAstroComponentElements } from '../utils/get-astro-component-elements.js'
import { getRuleOptions } from '../utils/get-rule-options.js'
import { isAstroComponentElement } from '../utils/is-astro-component-element.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const CLIENT_LOAD_ATTRIBUTE_NAME = 'client:load'
const DEFAULT_MAX = 1

export default createRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Disallow overuse of client:load — prefer client:idle or client:visible for non-critical components',
      category: 'performance',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-client-load-overuse`
    },
    messages: {
      preferLazyDirective:
        'Avoid client:load for non-critical components. Prefer client:idle (after page load) or client:visible (on viewport entry) to reduce Time to Interactive.',
      tooManyClientLoad:
        'This file uses client:load {{count}} times (max: {{max}}). Move non-critical components to client:idle or client:visible to reduce Time to Interactive.'
    },
    schema: [
      {
        type: 'object',
        properties: {
          max: {
            type: 'integer',
            minimum: 0,
            description: 'Maximum number of client:load usages allowed per file (default: 1).'
          }
        },
        additionalProperties: false
      }
    ]
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    const options = getRuleOptions(context)
    const max = typeof options.max === 'number' ? options.max : DEFAULT_MAX
    const collected: AstroAttributeNode[] = []

    const reportExcessUsages = (): void => {
      if (max === 0) {
        for (const attributeNode of collected) {
          reportAstroNode(context, attributeNode, 'preferLazyDirective')
        }
      } else {
        const firstExcess = collected[max]

        if (firstExcess) {
          context.report({
            loc: firstExcess.loc.start,
            messageId: 'tooManyClientLoad',
            data: { count: String(collected.length), max: String(max) }
          })
        }
      }
    }

    return {
      Program() {
        const astroComponents = getAstroComponentElements(context)

        forEachAstroAttribute(context, (attributeNode, elementNode) => {
          if (
            attributeNode.name === CLIENT_LOAD_ATTRIBUTE_NAME &&
            !isAstroComponentElement(elementNode, astroComponents)
          ) {
            collected.push(attributeNode)
          }
        })
      },
      'Program:exit'() {
        if (collected.length <= max) return

        reportExcessUsages()
      }
    }
  }
})
