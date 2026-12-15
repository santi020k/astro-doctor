import type { AST } from 'astro-eslint-parser'
import type { Rule } from 'eslint'

import { isJsxOpeningElement } from './is-jsx-opening-element.js'
import { isAstroFile } from './rule.js'

const COMPONENT_EXPORTS = new Set(['default'])
const IMAGE_EXPORTS = new Set(['Image', 'Picture'])

export const getAstroComponentElements = (
  context: Rule.RuleContext,
  source: 'astro' | 'astro:assets' = 'astro'
): readonly AST.JSXOpeningElement[] => {
  const elements: AST.JSXOpeningElement[] = []
  const componentExports = source === 'astro:assets' ? IMAGE_EXPORTS : COMPONENT_EXPORTS

  for (const statement of context.sourceCode.ast.body) {
    if (statement.type !== 'ImportDeclaration' || typeof statement.source.value !== 'string') continue

    if ('importKind' in statement && statement.importKind === 'type') continue
    if (source === 'astro:assets' ? statement.source.value !== source : !isAstroFile(statement.source.value)) continue

    for (const specifier of statement.specifiers) {
      if (specifier.type === 'ImportNamespaceSpecifier') continue

      if ('importKind' in specifier && specifier.importKind === 'type') continue

      const imported = specifier.type === 'ImportSpecifier' ? specifier.imported : undefined
      const importedName = imported?.type === 'Identifier' ? imported.name : (imported?.value ?? 'default')

      if (typeof importedName !== 'string' || !componentExports.has(importedName)) continue

      const [binding] = context.sourceCode.getDeclaredVariables(specifier)

      for (const { identifier } of binding?.references ?? []) {
        if (identifier.type !== 'JSXIdentifier' || !('parent' in identifier)) continue

        if (isJsxOpeningElement(identifier.parent)) elements.push(identifier.parent)
      }
    }
  }

  return elements
}
