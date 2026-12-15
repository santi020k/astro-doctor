import type { Scope, SourceCode } from 'eslint'

export const getCollectionReferences = (
  sourceCode: SourceCode
): ReadonlyMap<Scope.Reference['identifier'], 'namespace' | 'named'> => {
  const references = new Map<Scope.Reference['identifier'], 'namespace' | 'named'>()

  for (const statement of sourceCode.ast.body) {
    if (statement.type !== 'ImportDeclaration' || statement.source.value !== 'astro:content') continue
    if ('importKind' in statement && statement.importKind === 'type') continue

    for (const specifier of statement.specifiers) {
      if ('importKind' in specifier && specifier.importKind === 'type') continue
      const namespace = specifier.type === 'ImportNamespaceSpecifier'
      if (
        !namespace &&
        (specifier.type !== 'ImportSpecifier' ||
          specifier.imported.type !== 'Identifier' ||
          specifier.imported.name !== 'getCollection')
      )
        continue

      const [binding] = sourceCode.getDeclaredVariables(specifier)
      for (const reference of binding?.references ?? []) {
        references.set(reference.identifier, namespace ? 'namespace' : 'named')
      }
    }
  }

  return references
}
