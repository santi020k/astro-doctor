import type { Rule } from 'eslint'

const matchesHelper = (helpers: unknown, source: string, name: string): boolean =>
  Array.isArray(helpers) &&
  helpers.some(
    (helper: unknown) =>
      typeof helper === 'object' &&
      helper !== null &&
      'from' in helper &&
      'name' in helper &&
      helper.from === source &&
      helper.name === name
  )

export const getImageImportReferences = (context: Rule.RuleContext, helpers: unknown) => {
  const svgUrls = new Set<object>()
  const optimizedHelpers = new Set<object>()

  for (const statement of context.sourceCode.ast.body) {
    if (statement.type !== 'ImportDeclaration' || typeof statement.source.value !== 'string') continue
    if ('importKind' in statement && statement.importKind === 'type') continue

    const source = statement.source.value
    const svgUrl = /^[^?#]+\.svg\?url(?:[&#]|$)/iu.test(source)
    if (!svgUrl && !helpers) continue

    for (const specifier of statement.specifiers) {
      if ('importKind' in specifier && specifier.importKind === 'type') continue

      const isSvg = svgUrl && specifier.type === 'ImportDefaultSpecifier'
      if (
        !isSvg &&
        (specifier.type !== 'ImportSpecifier' ||
          specifier.imported.type !== 'Identifier' ||
          !matchesHelper(helpers, source, specifier.imported.name))
      )
        continue

      const [binding] = context.sourceCode.getDeclaredVariables(specifier)
      if (!binding || binding.references.some(reference => reference.isWrite())) continue
      const references = isSvg ? svgUrls : optimizedHelpers

      for (const { identifier } of binding.references) references.add(identifier)
    }
  }

  return { svgUrls, optimizedHelpers }
}
