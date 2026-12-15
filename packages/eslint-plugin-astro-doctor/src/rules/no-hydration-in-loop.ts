import type { Rule } from 'eslint'

import { RULE_DOCS_BASE_URL } from '../constants.js'
import { createIslandResolver } from '../utils/create-island-resolver.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const isMapped = (context: Rule.RuleContext, node: Rule.Node): boolean =>
  context.sourceCode.getAncestors(node).some((call, index, ancestors) => {
    if (call.type !== 'CallExpression') return false

    const callback = ancestors[index + 1]
    if (callback?.type !== 'ArrowFunctionExpression' && callback?.type !== 'FunctionExpression') return false
    if (call.arguments[0] !== callback) return false

    const { callee } = call
    if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier') return false

    if (callee.property.name !== 'map' && callee.property.name !== 'flatMap') return false

    const list = callee.object
    return list.type !== 'ArrayExpression' || list.elements.length > 1 || list.elements[0]?.type === 'SpreadElement'
  })

export default createRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Review client hydration inside map and flatMap callbacks',
      category: 'performance',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-hydration-in-loop`
    },
    messages: {
      mappedIsland:
        'client:{{directive}} creates a separate island for each item. Consider hydrating a single list component or rendering static rows.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    const resolveIsland = createIslandResolver(context)

    return {
      JSXOpeningElement(node: Rule.Node) {
        const island = resolveIsland(node)
        if (!island || !isMapped(context, node)) return

        context.report({
          loc: island.directive.loc,
          messageId: 'mappedIsland',
          data: { directive: island.directive.name.name }
        })
      }
    }
  }
})
