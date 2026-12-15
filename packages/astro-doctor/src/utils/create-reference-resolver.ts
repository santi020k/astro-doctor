import { posix } from 'node:path'

import { isPlainObject } from './is-plain-object.js'

const MODULE_EXTENSIONS = [
  '.ts',
  '.js',
  '.tsx',
  '.jsx',
  '.mjs',
  '.mts',
  '.cjs',
  '.cts',
  '.astro',
  '.vue',
  '.svelte',
  '.mdx',
  '.json'
]

interface ReferenceOptions {
  readonly files: ReadonlySet<string>
  readonly publicDirectory: string
  readonly base: string
  readonly compilerOptions: unknown
}

export const createReferenceResolver = ({ files, publicDirectory, base, compilerOptions }: ReferenceOptions) => {
  const options = isPlainObject(compilerOptions) ? compilerOptions : {}
  const aliases = isPlainObject(options.paths) ? Object.entries(options.paths) : []
  const baseUrl = typeof options.baseUrl === 'string' ? options.baseUrl : undefined
  const basePrefix = `${base.replace(/\/+$/u, '')}/`

  const expand = (source: string, reference: string): string[] => {
    if (reference.startsWith('/')) {
      const path = reference.startsWith(basePrefix) ? reference.slice(basePrefix.length) : reference.slice(1)

      return [posix.normalize(reference.slice(1)), posix.join(publicDirectory, path)]
    }

    if (reference.startsWith('.')) return [posix.join(posix.dirname(source), reference)]

    const guesses = [posix.join(posix.dirname(source), reference)]

    if (baseUrl !== undefined) guesses.push(posix.join(baseUrl, reference))

    for (const [alias, targets] of aliases) {
      if (!Array.isArray(targets)) continue

      const [prefix = '', suffix] = alias.split('*')
      if (suffix === undefined ? alias !== reference : !reference.startsWith(prefix) || !reference.endsWith(suffix))
        continue

      const wildcard = reference.slice(prefix.length, reference.length - (suffix?.length ?? 0))

      for (const target of targets) {
        if (typeof target !== 'string') continue

        const resolvedTarget = target.replaceAll('*', () => wildcard)
        guesses.push(posix.join(baseUrl ?? '.', resolvedTarget))
      }
    }

    return guesses
  }

  const resolvePath = (source: string, reference: string): string[] => {
    const clean = reference.replace(/(?<=.)[?#].*$/u, '')

    if (!clean) return []

    const matches: string[] = []

    if (!clean.startsWith('/') && posix.extname(clean)) {
      const publicFile = posix.join(publicDirectory, clean)

      if (files.has(publicFile)) matches.push(publicFile)
    }

    for (const guess of expand(source, clean)) {
      if (files.has(guess)) matches.push(guess)
      if (/\.[cm]?jsx?$/u.test(guess)) {
        const target = guess.replace(/j(sx?)$/u, 't$1')

        if (files.has(target)) matches.push(target)
      }

      if (posix.extname(guess)) continue

      for (const extension of MODULE_EXTENSIONS) {
        const direct = guess + extension
        const index = `${guess}/index${extension}`

        if (files.has(direct)) matches.push(direct)
        if (files.has(index)) matches.push(index)
      }
    }

    return matches
  }

  const resolveGlob = (source: string, patterns: readonly string[]): string[] => {
    const include: string[] = []
    const exclude: string[] = []

    for (const pattern of patterns) {
      if (pattern.startsWith('!')) exclude.push(...expand(source, pattern.slice(1)))
      else include.push(...expand(source, pattern))
    }

    return [...files].filter(
      file =>
        include.some(pattern => posix.matchesGlob(file, pattern)) &&
        !exclude.some(pattern => posix.matchesGlob(file, pattern))
    )
  }

  return { resolvePath, resolveGlob }
}
