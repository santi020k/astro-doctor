import type { AstroAttributeNode } from './astro-ast.js'
import { getAstroAttribute } from './attribute.js'

const isSvgUrl = (value: unknown): boolean => typeof value === 'string' && /^[^?#]+\.svg(?:[?#]|$)/iu.test(value)

const isSvgExpression = (expression: AstroAttributeNode['expression'], references: ReadonlySet<object>): boolean => {
  if (!expression) return false
  if ('consequent' in expression)
    return isSvgExpression(expression.consequent, references) && isSvgExpression(expression.alternate, references)
  if ('value' in expression) return isSvgUrl(expression.value)

  return 'quasis' in expression && expression.expressions.length === 0
    ? isSvgUrl(expression.quasis[0]?.value.cooked)
    : references.has(expression)
}

export const isDimensionedSvg = (
  source: AstroAttributeNode,
  attributes: readonly AstroAttributeNode[],
  svgReferences: ReadonlySet<object>,
  isPositiveDimension: (attribute: AstroAttributeNode | undefined) => boolean
): boolean =>
  (isSvgUrl(source.staticValue) || isSvgExpression(source.expression, svgReferences)) &&
  isPositiveDimension(getAstroAttribute(attributes, 'width')) &&
  isPositiveDimension(getAstroAttribute(attributes, 'height'))
