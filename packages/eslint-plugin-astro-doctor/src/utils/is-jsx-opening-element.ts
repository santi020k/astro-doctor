import type { AST } from 'astro-eslint-parser'

export const isJsxOpeningElement = (node: unknown): node is AST.JSXOpeningElement =>
  typeof node === 'object' && node !== null && 'type' in node && node.type === 'JSXOpeningElement'
