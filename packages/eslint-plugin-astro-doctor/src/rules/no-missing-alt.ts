import { RULE_DOCS_BASE_URL } from '../constants.js'
import { forEachAstroElement, reportAstroNode } from '../utils/astro-ast.js'
import { hasAstroAttribute } from '../utils/attribute.js'
import { createSpreadAttributeCheck } from '../utils/create-spread-attribute-check.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const IMAGE_ELEMENT_NAMES = new Set(['img', 'Image', 'Picture'])
const ALT_ATTRIBUTE_NAME = 'alt'

export default createRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Require alt attributes on image elements (<img>, <Image>, <Picture>)',
      category: 'accessibility',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-missing-alt`
    },
    messages: {
      missingAlt:
        'Image elements must have an alt attribute. Provide a descriptive text for meaningful images, or alt="" for decorative ones.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    return {
      Program() {
        const hasSpreadAlt = createSpreadAttributeCheck(context, ALT_ATTRIBUTE_NAME)

        forEachAstroElement(context, elementNode => {
          if (!IMAGE_ELEMENT_NAMES.has(elementNode.name)) return

          if (hasAstroAttribute(elementNode.attributes, ALT_ATTRIBUTE_NAME) || hasSpreadAlt(elementNode.openingElement))
            return

          reportAstroNode(context, elementNode, 'missingAlt')
        })
      }
    }
  }
})
