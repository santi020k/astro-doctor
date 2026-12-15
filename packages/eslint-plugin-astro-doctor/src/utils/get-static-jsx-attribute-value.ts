import type { AST } from 'astro-eslint-parser'

export const getStaticJsxAttributeValue = (value: AST.JSXAttribute['value']): unknown => {
  if (value === null) return true

  const expression = value.type === 'JSXExpressionContainer' ? value.expression : value

  if ('value' in expression) return expression.value

  return 'quasis' in expression && expression.expressions.length === 0 ? expression.quasis[0]?.value.cooked : undefined
}
