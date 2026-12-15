const CONTENT_EXTENSION = /\.(?:md|mdx|mdoc)$/iu
const BRACE_SUFFIX = /(\.)?\{([^{}]+)\}$/u

export const isContentGlob = (pattern: string): boolean => {
  if (pattern.startsWith('!')) return false
  if (CONTENT_EXTENSION.test(pattern)) return true

  const [, separator = '', alternatives] = BRACE_SUFFIX.exec(pattern) ?? []
  return alternatives?.split(',').some(option => CONTENT_EXTENSION.test(separator + option)) ?? false
}
