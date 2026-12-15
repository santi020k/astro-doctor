import type { AST } from 'astro-eslint-parser'
import type { Rule, Scope } from 'eslint'

import { MAX_IMAGE_DIMENSION_STEPS } from '../constants.js'
import type { AstroAttributeNode } from './astro-ast.js'
import { coversPropValues, type SizeProp } from './covers-prop-values.js'
import { getStableDefinitions } from './get-stable-definitions.js'

const positiveInteger = (value: number): boolean => Number.isInteger(value) && value > 0

const getSizeProp = (definition: Scope.Definition | undefined): SizeProp | undefined => {
  if (definition?.type !== 'Variable' || definition.parent.kind !== 'const') return
  const { id, init } = definition.node
  if (
    id.type !== 'ObjectPattern' ||
    init?.type !== 'MemberExpression' ||
    init.computed ||
    init.object.type !== 'Identifier' ||
    init.object.name !== 'Astro' ||
    init.property.type !== 'Identifier' ||
    init.property.name !== 'props'
  )
    return

  for (const property of id.properties) {
    if (property.type !== 'Property' || property.value.type !== 'AssignmentPattern') continue
    const { left, right } = property.value
    if (left !== definition.name || right.type !== 'Literal' || typeof right.value !== 'string') continue
    if (property.computed || property.key.type !== 'Identifier') return
    return { name: property.key.name, fallback: right.value, declaration: definition.node }
  }
  return undefined
}

export const createImageDimensionCheck = (context: Rule.RuleContext) => {
  let definitions: ReadonlyMap<object, Scope.Definition> | undefined
  const resolve = (identifier: object) => {
    definitions ??= getStableDefinitions(context)
    return definitions.get(identifier)
  }

  return (attribute: AstroAttributeNode | undefined): boolean => {
    if (!attribute) return false

    const { staticValue, expression } = attribute
    if (typeof staticValue === 'string')
      return /^\d+$/u.test(staticValue.trim()) && positiveInteger(Number(staticValue))
    if (typeof staticValue === 'number') return positiveInteger(staticValue)

    let steps = 0
    const check = (
      node: AST.JSXSpreadAttribute['argument']['parent'] | Scope.Scope['block'] | null | undefined,
      accept: (value: number) => boolean
    ): boolean => {
      steps += 1
      if (!node || steps > MAX_IMAGE_DIMENSION_STEPS) return false

      switch (node.type) {
        case 'Literal':
          return typeof node.value === 'number' && accept(node.value)
        case 'Identifier': {
          const definition = resolve(node)
          return (
            definition?.type === 'Variable' &&
            definition.parent.kind === 'const' &&
            definition.node.id.type === 'Identifier' &&
            check(definition.node.init, accept)
          )
        }
        case 'ConditionalExpression':
          return check(node.consequent, accept) && check(node.alternate, accept)
        case 'BinaryExpression': {
          const { operator, right } = node
          if (operator !== '*' && operator !== '/') return false
          if (right.type !== 'Literal' || typeof right.value !== 'number' || !positiveInteger(right.value)) return false
          const factor = right.value
          return check(node.left, value => accept(operator === '*' ? value * factor : value / factor))
        }
        case 'MemberExpression': {
          if (!node.computed || node.object.type !== 'ObjectExpression' || node.property.type !== 'Identifier')
            return false
          const prop = getSizeProp(resolve(node.property))
          if (!prop) return false

          const keys = new Set<string>()
          for (const property of node.object.properties) {
            if (property.type !== 'Property' || property.kind !== 'init' || property.computed) return false
            if (property.key.type !== 'Identifier' && property.key.type !== 'Literal') return false
            const key = property.key.type === 'Identifier' ? property.key.name : property.key.value
            if (typeof key !== 'string' || key === '__proto__' || !check(property.value, accept)) return false
            keys.add(key)
          }
          return keys.has(prop.fallback) && coversPropValues(context, prop, keys)
        }
        default:
          return false
      }
    }

    return expression?.type !== 'JSXEmptyExpression' && check(expression, positiveInteger)
  }
}
