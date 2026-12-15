import type { AstroAttributeNode } from './astro-ast.js'
import { getAstroAttribute, getAstroAttributeValue } from './attribute.js'

const hasWidthDescriptors = (sourceSet: string): boolean => {
  const widths = new Set<string>()

  for (const candidate of sourceSet.split(',')) {
    const width = /^\S+\s+([1-9]\d*)w$/u.exec(candidate.trim())?.[1]
    if (!width || widths.has(width)) return false

    widths.add(width)
  }

  return widths.size > 1
}

const getReceiver = (expression: AstroAttributeNode['expression'], name: string): AstroAttributeNode['expression'] => {
  if (!expression || !('object' in expression) || !('computed' in expression) || expression.computed) return

  return 'name' in expression.property && expression.property.name === name ? expression.object : undefined
}

export const isResponsiveImage = (attributes: readonly AstroAttributeNode[]): boolean => {
  const sourceSet = getAstroAttribute(attributes, 'srcset')

  if (!sourceSet || !getAstroAttributeValue(attributes, 'sizes')?.trim()) return false

  return typeof sourceSet.staticValue === 'string'
    ? hasWidthDescriptors(sourceSet.staticValue)
    : Boolean(getReceiver(getReceiver(sourceSet.expression, 'attribute'), 'srcSet'))
}
