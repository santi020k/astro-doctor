import ts from 'typescript'

export interface ListenerContext {
  readonly source: ts.SourceFile
  readonly options: ReadonlyMap<ts.Expression, ts.Expression>
  readonly guarded: ReadonlySet<ts.Node>
}

const isOptionsArgument = (reference: ts.Identifier): boolean => {
  const call = reference.parent
  if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return false

  const [, , options] = call.arguments
  return options === reference && ['addEventListener', 'removeEventListener'].includes(call.expression.name.text)
}

const getGuardBody = (condition: ts.Identifier): readonly ts.Statement[] => {
  const test = condition.parent
  if (ts.isPrefixUnaryExpression(test) && test.operator === ts.SyntaxKind.ExclamationToken) {
    const branch = test.parent
    return ts.isIfStatement(branch) && ts.isBlock(branch.thenStatement) ? branch.thenStatement.statements : []
  }

  if (!ts.isIfStatement(test) || !ts.isBlock(test.parent) || test.elseStatement) return []

  const { thenStatement } = test
  const exit = ts.isBlock(thenStatement) ? thenStatement.statements[0] : thenStatement
  if (!exit || !ts.isReturnStatement(exit)) return []

  const { statements } = test.parent
  return statements.slice(statements.indexOf(test) + 1)
}

export const getListenerContext = (source: ts.SourceFile, reruns: boolean): ListenerContext => {
  const options = new Map<ts.Expression, ts.Expression>()
  const guarded = new Set<ts.Node>()
  const bindings: ts.VariableDeclaration[] = []
  const references = new Map<string, ts.Identifier[]>()

  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) bindings.push(node)
    if (ts.isIdentifier(node)) {
      if (
        (ts.isPropertyAccessExpression(node.parent) || ts.isPropertyAssignment(node.parent)) &&
        node.parent.name === node
      )
        return

      const identifiers = references.get(node.text)
      if (identifiers) identifiers.push(node)
      else references.set(node.text, [node])
    }

    ts.forEachChild(node, visit)
  }

  visit(source)

  for (const { name, initializer, parent: declarations } of bindings) {
    if (
      !ts.isIdentifier(name) ||
      !initializer ||
      !ts.isVariableDeclarationList(declarations) ||
      !ts.isVariableStatement(declarations.parent) ||
      declarations.parent.modifiers
    )
      continue

    const scope = declarations.parent.parent
    if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue

    const uses = references
      .get(name.text)
      ?.filter(reference => reference !== name && reference.pos >= scope.pos && reference.end <= scope.end)
    if (!uses?.length) continue

    if (declarations.flags & ts.NodeFlags.Const) {
      if (uses.every(isOptionsArgument)) {
        for (const reference of uses) options.set(reference, initializer)
      }
      continue
    }

    if (
      reruns ||
      !ts.isSourceFile(scope) ||
      !(declarations.flags & ts.NodeFlags.Let) ||
      initializer.kind !== ts.SyntaxKind.FalseKeyword
    )
      continue

    const [condition, assigned, unexpected] = uses
    if (!condition || !assigned || unexpected) continue

    const [assignment, ...following] = getGuardBody(condition)
    if (!assignment || !ts.isExpressionStatement(assignment)) continue

    const { expression } = assignment
    if (
      !ts.isBinaryExpression(expression) ||
      expression.left !== assigned ||
      expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      expression.right.kind !== ts.SyntaxKind.TrueKeyword
    )
      continue

    for (const statement of following) {
      if (ts.isExpressionStatement(statement)) guarded.add(statement.expression)
    }
  }

  return { source, options, guarded }
}
