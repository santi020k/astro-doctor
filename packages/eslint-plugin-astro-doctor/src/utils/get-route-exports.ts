import type { Scope, SourceCode } from 'eslint'

interface RouteExports {
  readonly staticPaths?: Scope.Scope['block']
  readonly onDemand: boolean
}

export const getRouteExports = (sourceCode: SourceCode): RouteExports => {
  const bindings = sourceCode.scopeManager.scopes.find(scope => scope.type === 'module')?.set
  let staticPaths: Scope.Scope['block'] | undefined
  let onDemand = false

  const checkExport = (name: string, declaration: Scope.Scope['block']) => {
    if (name === 'getStaticPaths') staticPaths = declaration
    if (
      name === 'prerender' &&
      declaration.type === 'VariableDeclarator' &&
      declaration.init?.type === 'Literal' &&
      declaration.init.value === false
    )
      onDemand = true
  }

  for (const statement of sourceCode.ast.body) {
    if (statement.type !== 'ExportNamedDeclaration' || ('exportKind' in statement && statement.exportKind === 'type'))
      continue

    const declaration = statement.declaration
    if (declaration?.type === 'FunctionDeclaration' && declaration.id) checkExport(declaration.id.name, declaration)

    if (declaration?.type === 'VariableDeclaration') {
      for (const variable of declaration.declarations) {
        if (variable.id.type === 'Identifier') checkExport(variable.id.name, variable)
      }
    }

    for (const specifier of statement.specifiers) {
      if (specifier.exported.type !== 'Identifier' || ('exportKind' in specifier && specifier.exportKind === 'type'))
        continue

      const local =
        !statement.source && specifier.local.type === 'Identifier'
          ? bindings?.get(specifier.local.name)?.defs[0]?.node
          : undefined

      checkExport(specifier.exported.name, local ?? specifier)
    }
  }

  return { staticPaths, onDemand }
}
