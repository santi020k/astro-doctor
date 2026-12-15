import type { Scope } from 'eslint'

const BODY_METHODS = new Set(['arrayBuffer', 'blob', 'bytes', 'formData', 'json', 'text'])

interface AwaitedFetch {
  readonly request: Scope.Scope['block']
  readonly expression: Scope.Scope['block']
}

export const getAwaitedFetch = (
  statement: Scope.Scope['block'],
  globalFetch: ReadonlySet<Scope.Reference['identifier']>
): AwaitedFetch | undefined => {
  if (
    statement.type !== 'ExpressionStatement' &&
    (statement.type !== 'VariableDeclaration' || statement.declarations.length !== 1)
  )
    return undefined
  const expression = statement.type === 'ExpressionStatement' ? statement.expression : statement.declarations[0]?.init
  if (expression?.type !== 'AwaitExpression') return undefined

  let request = expression.argument
  if (
    request.type === 'CallExpression' &&
    request.callee.type === 'MemberExpression' &&
    !request.callee.computed &&
    request.callee.property.type === 'Identifier'
  ) {
    const { object, property } = request.callee
    if (property.name === 'then' && object.type === 'CallExpression') request = object
    else if (BODY_METHODS.has(property.name) && object.type === 'AwaitExpression') request = object.argument
  }

  if (request.type !== 'CallExpression' || request.callee.type !== 'Identifier' || !globalFetch.has(request.callee))
    return undefined

  const [input, options] = request.arguments
  if (!input || input.type === 'SpreadElement' || input.type === 'NewExpression') return undefined

  if (options) {
    if (options.type !== 'ObjectExpression') return undefined

    for (const property of options.properties) {
      if (property.type !== 'Property' || property.computed) return undefined

      if (property.key.type !== 'Identifier' && property.key.type !== 'Literal') return undefined
      const key = property.key.type === 'Identifier' ? property.key.name : property.key.value
      if (key === 'method' && (property.value.type !== 'Literal' || property.value.value !== 'GET')) return undefined
    }
  }

  return { request, expression }
}
