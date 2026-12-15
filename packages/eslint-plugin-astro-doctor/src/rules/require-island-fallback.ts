import { RULE_DOCS_BASE_URL } from '../constants.js'
import type { AstroElementNode } from '../utils/astro-ast.js'
import { forEachAstroElement, reportAstroNode } from '../utils/astro-ast.js'
import { hasAstroAttribute } from '../utils/attribute.js'
import { getAstroComponentElements } from '../utils/get-astro-component-elements.js'
import { getStaticJsxAttributeValue } from '../utils/get-static-jsx-attribute-value.js'
import { isAstroComponentElement } from '../utils/is-astro-component-element.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const CLIENT_ONLY_ATTRIBUTE_NAME = 'client:only'
const SERVER_DEFER_ATTRIBUTE_NAME = 'server:defer'
const SLOT_ATTRIBUTE_NAME = 'slot'
const FALLBACK_SLOT_VALUE = 'fallback'

const hasFallbackSlot = (elementNode: AstroElementNode): boolean =>
  Boolean(
    elementNode.openingElement.parent?.children.some(
      child =>
        child.type === 'JSXElement' &&
        child.openingElement.attributes.some(
          attribute =>
            attribute.type !== 'JSXSpreadAttribute' &&
            attribute.name.type === 'JSXIdentifier' &&
            attribute.name.name === SLOT_ATTRIBUTE_NAME &&
            getStaticJsxAttributeValue(attribute.value) === FALLBACK_SLOT_VALUE
        )
    )
  )

export default createRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Require fallback content for client-only and deferred server islands',
      category: 'accessibility',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/require-island-fallback`
    },
    messages: {
      clientOnlyFallback:
        'client:only skips server rendering. Add an element with slot="fallback" so users are not left with empty UI while the island loads.',
      serverDeferFallback:
        'server:defer renders later on demand. Add an element with slot="fallback" to preserve useful initial UI.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    return {
      Program() {
        const astroComponents = getAstroComponentElements(context)

        forEachAstroElement(context, elementNode => {
          if (hasFallbackSlot(elementNode)) return

          const attributes = elementNode.attributes

          if (
            hasAstroAttribute(attributes, CLIENT_ONLY_ATTRIBUTE_NAME) &&
            !isAstroComponentElement(elementNode, astroComponents)
          ) {
            reportAstroNode(context, elementNode, 'clientOnlyFallback')

            return
          }

          if (!hasAstroAttribute(attributes, SERVER_DEFER_ATTRIBUTE_NAME)) return

          reportAstroNode(context, elementNode, 'serverDeferFallback')
        })
      }
    }
  }
})
