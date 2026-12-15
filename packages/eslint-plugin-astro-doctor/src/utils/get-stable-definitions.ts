import type { Rule, Scope } from 'eslint'

export const getStableDefinitions = (context: Rule.RuleContext): ReadonlyMap<object, Scope.Definition> => {
  const definitions = new Map<object, Scope.Definition>()

  for (const scope of context.sourceCode.scopeManager.scopes) {
    for (const variable of scope.variables) {
      const [definition] = variable.defs
      if (!definition || variable.references.some(reference => reference.isWrite() && !reference.init)) continue

      for (const reference of variable.references) definitions.set(reference.identifier, definition)
    }
  }

  return definitions
}
