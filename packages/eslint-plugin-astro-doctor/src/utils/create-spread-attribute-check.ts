import type { AST } from 'astro-eslint-parser'
import type { Rule, Scope } from 'eslint'

import { TYPE_WRAPPERS } from '../constants.js'
import { getStableDefinitions } from './get-stable-definitions.js'

export const createSpreadAttributeCheck = (context: Rule.RuleContext, name: string) => {
  let definitions: ReadonlyMap<object, Scope.Definition> | undefined

  const hasProperty = (
    expression: AST.JSXSpreadAttribute['argument']['parent'] | Scope.Scope['block'] | null | undefined,
    visited = new Set<object>()
  ): boolean => {
    if (!expression || visited.has(expression)) return false
    visited.add(expression)

    if (TYPE_WRAPPERS.has(expression.type) && 'expression' in expression && typeof expression.expression === 'object')
      return hasProperty(expression.expression, visited)

    if (expression.type === 'Identifier') {
      definitions ??= getStableDefinitions(context)
      const definition = definitions.get(expression)

      return (
        definition?.type === 'Variable' &&
        definition.parent.kind === 'const' &&
        definition.node.id.type === 'Identifier' &&
        hasProperty(definition.node.init, visited)
      )
    }

    if (expression.type !== 'ObjectExpression') return false

    return expression.properties.some(property => {
      if (property.type === 'SpreadElement') return hasProperty(property.argument, visited)

      return property.key.type === 'Literal'
        ? property.key.value === name
        : !property.computed && property.key.type === 'Identifier' && property.key.name === name
    })
  }

  return (element: AST.JSXOpeningElement): boolean =>
    element.attributes.some(attribute => attribute.type === 'JSXSpreadAttribute' && hasProperty(attribute.argument))
}
