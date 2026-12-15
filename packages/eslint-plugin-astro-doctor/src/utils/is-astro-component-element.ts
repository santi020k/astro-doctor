import type { AST } from 'astro-eslint-parser'

import type { AstroElementNode } from './astro-ast.js'

export const isAstroComponentElement = (
  element: AstroElementNode,
  astroComponents: readonly AST.JSXOpeningElement[]
): boolean => astroComponents.includes(element.openingElement)
