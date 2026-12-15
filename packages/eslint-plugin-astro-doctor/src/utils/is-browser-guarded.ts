import type { Rule, Scope } from 'eslint'

const IGNORED_ANCESTORS = new Set(['TSTypeQuery', 'AstroFragment'])

const isBrowserBranch = (test: Scope.Scope['block'], truthy: boolean, name: string): boolean => {
  if (test.type === 'UnaryExpression' && test.operator === '!') return isBrowserBranch(test.argument, !truthy, name)

  if (test.type === 'LogicalExpression' && test.operator === (truthy ? '&&' : '||'))
    return isBrowserBranch(test.left, truthy, name) || isBrowserBranch(test.right, truthy, name)

  if (test.type === 'MemberExpression' && !test.computed && test.property.type === 'Identifier') {
    const { object, property } = test
    return object.type === 'Identifier' && object.name === 'globalThis'
      ? truthy && ['window', 'document', name].includes(property.name)
      : !truthy &&
          property.name === 'SSR' &&
          object.type === 'MemberExpression' &&
          !object.computed &&
          object.property.type === 'Identifier' &&
          object.property.name === 'env' &&
          object.object.type === 'MetaProperty' &&
          object.object.meta.name === 'import'
  }

  if (test.type !== 'BinaryExpression' || !['===', '==', '!==', '!='].includes(test.operator)) return false

  const [probe, value] = test.left.type === 'UnaryExpression' ? [test.left, test.right] : [test.right, test.left]
  if (
    probe.type !== 'UnaryExpression' ||
    probe.operator !== 'typeof' ||
    probe.argument.type !== 'Identifier' ||
    value.type !== 'Literal' ||
    !['window', 'document', name].includes(probe.argument.name)
  )
    return false

  const equal = truthy === test.operator.startsWith('=')
  return equal ? value.value === 'object' || value.value === 'function' : value.value === 'undefined'
}

const exits = (statement: Scope.Scope['block'] | undefined): boolean => {
  const last = statement?.type === 'BlockStatement' ? statement.body.at(-1) : statement
  return last?.type === 'ReturnStatement' || last?.type === 'ThrowStatement'
}

export const isBrowserGuarded = (identifier: Extract<Rule.Node, { type: 'Identifier' }>): boolean => {
  const { name } = identifier
  let branch: Rule.Node = identifier
  while (branch.parent) {
    const parent: Rule.Node = branch.parent
    if (IGNORED_ANCESTORS.has(parent.type)) return true
    if (
      (parent.type === 'IfStatement' || parent.type === 'ConditionalExpression') &&
      branch !== parent.test &&
      isBrowserBranch(parent.test, branch === parent.consequent, name)
    )
      return true

    if (
      parent.type === 'LogicalExpression' &&
      parent.right === branch &&
      parent.operator !== '??' &&
      isBrowserBranch(parent.left, parent.operator === '&&', name)
    )
      return true

    if (parent.type === 'BlockStatement' || parent.type === 'Program') {
      for (const statement of parent.body) {
        if (statement === branch) break
        if (
          statement.type === 'IfStatement' &&
          exits(statement.consequent) &&
          isBrowserBranch(statement.test, false, name)
        )
          return true
      }
    }

    branch = parent
  }

  return false
}
