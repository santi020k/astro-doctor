import type { AstroAttributeNode } from './astro-ast.js'

export const isOptimizedImage = (source: AstroAttributeNode, paths: unknown, helpers: ReadonlySet<object>): boolean => {
  const { expression, staticValue } = source

  return expression && 'callee' in expression && 'optional' in expression && !expression.optional
    ? helpers.has(expression.callee)
    : typeof staticValue === 'string' &&
        Array.isArray(paths) &&
        staticValue.startsWith('/') &&
        !staticValue.endsWith('/') &&
        !/\/\/|[\\?#%\s]|\/\.{1,2}(?:\/|$)/u.test(staticValue) &&
        paths.some(
          (path: unknown) =>
            typeof path === 'string' &&
            path !== '/' &&
            (path.endsWith('/') ? staticValue.startsWith(path) : staticValue === path)
        )
}
