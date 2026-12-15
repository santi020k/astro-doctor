import typescript from 'typescript'

export const MISSING_PROPERTY = null

interface StaticProperty {
  readonly index: number
  readonly value?: typescript.Expression
}

interface StaticIntegration {
  readonly index: number
  readonly moduleName?: string
}

export interface StaticConfig {
  readonly property: (...path: string[]) => StaticProperty | null | undefined
  readonly integrations?: readonly StaticIntegration[]
}

export const parseStaticConfig = (fileName: string, content: string): StaticConfig | undefined => {
  const source = typescript.createSourceFile(fileName, content, typescript.ScriptTarget.Latest)
  const bindings = new Map<string, typescript.Expression>()
  const defaultImports = new Map<string, string>()
  let exported: typescript.Expression | undefined

  for (const statement of source.statements) {
    if (typescript.isExportAssignment(statement)) exported = statement.expression

    if (typescript.isImportDeclaration(statement) && typescript.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause

      if (!clause || clause.isTypeOnly) continue

      if (clause.name) defaultImports.set(clause.name.text, statement.moduleSpecifier.text)

      if (!clause.namedBindings || !typescript.isNamedImports(clause.namedBindings)) continue

      for (const specifier of clause.namedBindings.elements) {
        if (specifier.isTypeOnly || specifier.propertyName?.text !== 'default') continue

        defaultImports.set(specifier.name.text, statement.moduleSpecifier.text)
      }
    }

    if (typescript.isExpressionStatement(statement)) {
      const { expression } = statement

      if (fileName.endsWith('.json')) exported = expression

      if (
        typescript.isBinaryExpression(expression) &&
        expression.operatorToken.kind === typescript.SyntaxKind.EqualsToken &&
        expression.left.getText(source) === 'module.exports'
      ) {
        exported = expression.right
      }
    }

    if (!typescript.isVariableStatement(statement) || !(statement.declarationList.flags & typescript.NodeFlags.Const))
      continue

    for (const declaration of statement.declarationList.declarations) {
      if (typescript.isIdentifier(declaration.name) && declaration.initializer) {
        bindings.set(declaration.name.text, declaration.initializer)
      }
    }
  }

  const resolveValue = (initialValue: typescript.Expression | undefined): typescript.Expression | undefined => {
    const visited = new Set<typescript.Expression>()
    let expression = initialValue

    while (expression && !visited.has(expression)) {
      visited.add(expression)

      if (typescript.isIdentifier(expression)) {
        expression = bindings.get(expression.text)
      } else if (
        typescript.isAsExpression(expression) ||
        typescript.isSatisfiesExpression(expression) ||
        typescript.isParenthesizedExpression(expression)
      ) {
        expression = expression.expression
      } else if (
        typescript.isCallExpression(expression) &&
        typescript.isIdentifier(expression.expression) &&
        expression.expression.text === 'defineConfig'
      ) {
        expression = expression.arguments[0]
      } else {
        return expression
      }
    }

    return undefined
  }

  const root = resolveValue(exported)

  if (!root || !typescript.isObjectLiteralExpression(root)) return undefined

  const findProperty = (object: typescript.ObjectLiteralExpression, key: string): StaticProperty | null | undefined => {
    const pending = [...object.properties]
    const visited = new Set([object])

    while (pending.length > 0) {
      const member = pending.pop()

      if (!member) break

      if (typescript.isSpreadAssignment(member)) {
        const spread = resolveValue(member.expression)

        if (!spread || !typescript.isObjectLiteralExpression(spread)) return undefined

        if (!visited.has(spread)) {
          visited.add(spread)
          pending.push(...spread.properties)
        }

        continue
      }

      const name = member.name

      if (typescript.isComputedPropertyName(name)) return undefined

      if (!(typescript.isIdentifier(name) || typescript.isStringLiteral(name)) || name.text !== key) continue

      if (!typescript.isPropertyAssignment(member) && !typescript.isShorthandPropertyAssignment(member))
        return undefined

      return {
        index: name.getStart(source),
        value: resolveValue(typescript.isPropertyAssignment(member) ? member.initializer : member.name)
      }
    }

    return MISSING_PROPERTY
  }

  const property = (...path: string[]): StaticProperty | null | undefined => {
    let current: StaticProperty = { index: root.getStart(source), value: root }

    for (const key of path) {
      if (!current.value || !typescript.isObjectLiteralExpression(current.value)) return undefined

      const next = findProperty(current.value, key)

      if (!next) return next

      current = next
    }

    return current
  }

  const integrations = property('integrations')

  if (integrations === MISSING_PROPERTY) return { property, integrations: [] }
  if (!integrations?.value || !typescript.isArrayLiteralExpression(integrations.value)) return { property }

  return {
    property,
    integrations: integrations.value.elements.map(element => {
      const call = resolveValue(element)
      const index = (call ?? element).getStart(source)

      return call && typescript.isCallExpression(call) && typescript.isIdentifier(call.expression)
        ? { index, moduleName: defaultImports.get(call.expression.text) }
        : { index }
    })
  }
}
