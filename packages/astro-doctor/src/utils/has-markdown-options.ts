import typescript from 'typescript'

export const hasMarkdownOptions = (value: typescript.Expression): boolean =>
  typescript.isArrayLiteralExpression(value)
    ? value.elements.some(element => !typescript.isSpreadElement(element))
    : typescript.isObjectLiteralExpression(value) &&
      value.properties.some(property => !typescript.isSpreadAssignment(property))
