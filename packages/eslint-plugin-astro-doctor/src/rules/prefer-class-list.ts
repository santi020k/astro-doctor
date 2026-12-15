import { RULE_DOCS_BASE_URL } from '../constants.js'
import { forEachAstroAttribute, reportAstroNode } from '../utils/astro-ast.js'
import { isClassListExpression } from '../utils/is-class-list-expression.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const CLASS_ATTRIBUTE_NAME = 'class'

export default createRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Prefer class:list when combining complete class names dynamically',
      category: 'best-practices',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/prefer-class-list`
    },
    messages: {
      preferClassList:
        'Use class:list to combine complete class names. Pass conditional classes as object keys and keep dynamic name fragments together.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    return {
      Program() {
        forEachAstroAttribute(context, attributeNode => {
          if (attributeNode.name !== CLASS_ATTRIBUTE_NAME) return

          if (!isClassListExpression(attributeNode)) return

          reportAstroNode(context, attributeNode, 'preferClassList')
        })
      }
    }
  }
})
