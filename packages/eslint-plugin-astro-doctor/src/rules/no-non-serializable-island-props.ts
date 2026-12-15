import type { AST } from 'astro-eslint-parser'
import type { Rule, Scope } from 'eslint'

import { RULE_DOCS_BASE_URL, TYPE_WRAPPERS } from '../constants.js'
import { createIslandResolver } from '../utils/create-island-resolver.js'
import { getStableDefinitions } from '../utils/get-stable-definitions.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const createFunctionCheck = (context: Rule.RuleContext) => {
  const definitions = getStableDefinitions(context)

  const hasFunction = (
    expression: AST.JSXSpreadAttribute['argument']['parent'] | Scope.Scope['block'] | null | undefined,
    visited = new Set<object>()
  ): boolean => {
    if (!expression || visited.has(expression)) return false
    visited.add(expression)

    if (TYPE_WRAPPERS.has(expression.type) && 'expression' in expression && typeof expression.expression === 'object')
      return hasFunction(expression.expression, visited)

    switch (expression.type) {
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        return true
      case 'Identifier': {
        const definition = definitions.get(expression)
        return (
          definition?.type === 'FunctionName' ||
          (definition?.type === 'Variable' &&
            definition.node.id.type === 'Identifier' &&
            hasFunction(definition.node.init, visited))
        )
      }
      case 'ArrayExpression':
        return expression.elements.some(item =>
          hasFunction(item?.type === 'SpreadElement' ? item.argument : item, visited)
        )
      case 'ObjectExpression':
        return expression.properties.some(property =>
          property.type === 'SpreadElement'
            ? hasFunction(property.argument, visited)
            : property.kind === 'init' && hasFunction(property.value, visited)
        )
      default:
        return false
    }
  }

  return hasFunction
}

export default createRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow function props on hydrated islands',
      category: 'best-practices',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-non-serializable-island-props`
    },
    messages: {
      functionProp:
        'Astro cannot serialize functions for client hydration. Pass data and define the callback inside the island.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    const resolveIsland = createIslandResolver(context)
    let hasFunction: ReturnType<typeof createFunctionCheck> | undefined

    return {
      JSXOpeningElement(node: Rule.Node) {
        const island = resolveIsland(node)
        if (!island) return
        hasFunction ??= createFunctionCheck(context)

        for (const attribute of island.element.attributes) {
          if (attribute.type !== 'JSXSpreadAttribute' && attribute.name.type !== 'JSXIdentifier') continue

          const value = attribute.type === 'JSXSpreadAttribute' ? attribute.argument : attribute.value
          if (!value) continue

          const expression = value.type === 'JSXExpressionContainer' ? value.expression : value
          if (expression.type === 'JSXEmptyExpression' || expression.type === 'JSXSpreadChild') continue

          if (hasFunction(expression)) context.report({ loc: attribute.loc, messageId: 'functionProp' })
        }
      }
    }
  }
})
