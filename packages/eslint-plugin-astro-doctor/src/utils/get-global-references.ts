import type { Scope, SourceCode } from 'eslint'

export const getGlobalReferences = (
  sourceCode: SourceCode,
  names: ReadonlySet<string>
): ReadonlySet<Scope.Reference['identifier']> => {
  const references = new Set<Scope.Reference['identifier']>()
  for (const scope of sourceCode.scopeManager.scopes) {
    for (const reference of scope.references) {
      if (!names.has(reference.identifier.name) || reference.resolved?.defs.length) continue
      if ('isValueReference' in reference && !reference.isValueReference) continue
      references.add(reference.identifier)
    }
  }

  return references
}
