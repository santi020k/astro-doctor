import ts from 'typescript'

export interface ListenerOptions {
  readonly managed: boolean
  readonly capture?: boolean
}

const literalFlag = (expression: ts.Expression): boolean | undefined => {
  if (
    ts.isAsExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isParenthesizedExpression(expression)
  ) {
    return literalFlag(expression.expression)
  }
  if (expression.kind === ts.SyntaxKind.TrueKeyword) return true
  return expression.kind === ts.SyntaxKind.FalseKeyword ? false : undefined
}

export const getListenerOptions = (options?: ts.Expression): ListenerOptions => {
  if (!options) return { managed: false, capture: false }
  if (ts.isAsExpression(options) || ts.isSatisfiesExpression(options) || ts.isParenthesizedExpression(options)) {
    return getListenerOptions(options.expression)
  }
  if (!ts.isObjectLiteralExpression(options)) return { managed: false, capture: literalFlag(options) }

  const seen = new Set<string>()
  let capture: boolean | undefined = false
  let managed = false
  for (const property of options.properties.toReversed()) {
    const { name } = property
    if (!name || ts.isComputedPropertyName(name)) {
      return { managed, capture: seen.has('capture') ? capture : undefined }
    }
    if (!(ts.isIdentifier(name) || ts.isStringLiteral(name)) || seen.has(name.text)) continue
    seen.add(name.text)

    if (name.text === 'capture') {
      capture = ts.isPropertyAssignment(property) ? literalFlag(property.initializer) : undefined
    }
    if (name.text === 'signal' && ts.isShorthandPropertyAssignment(property)) managed = true
    if (!ts.isPropertyAssignment(property)) continue
    const { initializer } = property
    if (name.text === 'once' && literalFlag(initializer)) managed = true
    if (
      name.text === 'signal' &&
      initializer.kind !== ts.SyntaxKind.NullKeyword &&
      !(ts.isIdentifier(initializer) && initializer.text === 'undefined')
    )
      managed = true
  }

  return { managed, capture }
}
