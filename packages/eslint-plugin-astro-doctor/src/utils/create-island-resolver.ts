import type { AST } from 'astro-eslint-parser'
import type { Rule } from 'eslint'

import { getAstroComponentElements } from './get-astro-component-elements.js'
import { isJsxOpeningElement } from './is-jsx-opening-element.js'

interface HydratedIsland {
  readonly element: AST.JSXOpeningElement
  readonly directive: AST.JSXNamespacedName
}

export const createIslandResolver = (context: Rule.RuleContext) => {
  let astroComponents: Set<AST.JSXOpeningElement> | undefined

  return (element: unknown): HydratedIsland | undefined => {
    if (!isJsxOpeningElement(element)) return undefined

    const { name } = element
    if (name.type !== 'JSXMemberExpression' && (name.type !== 'JSXIdentifier' || !/^[A-Z]/u.test(name.name)))
      return undefined

    for (const attribute of element.attributes) {
      if (attribute.type === 'JSXSpreadAttribute' || attribute.name.type !== 'JSXNamespacedName') continue
      if (attribute.name.namespace.name !== 'client') continue

      astroComponents ??= new Set([
        ...getAstroComponentElements(context),
        ...getAstroComponentElements(context, 'astro:assets')
      ])
      if (!astroComponents.has(element)) return { element, directive: attribute.name }
    }

    return undefined
  }
}
