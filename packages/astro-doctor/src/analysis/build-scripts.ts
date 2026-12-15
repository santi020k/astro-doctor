import { readFileSync, realpathSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

import { parse } from 'es-module-lexer'

import { isFileInDirectory } from '../utils/is-file-in-directory.js'

interface ScriptFile {
  readonly bytes: number
  readonly imports: readonly string[] | undefined
}

export const BUILD_ORIGIN = 'https://build.invalid'

const staticImports = (source: string): string[] | undefined => {
  try {
    const [imports] = parse(source)

    return imports.flatMap(entry =>
      entry.type === 'static' || entry.type === 'reexport-star' ? [entry.specifier] : []
    )
  } catch {
    return undefined
  }
}

export const createBuildScripts = (root: string, base: string, origin: string) => {
  const cache = new Map<string, ScriptFile>()
  const prefix = base.endsWith('/') ? base : `${base}/`

  const readScript = (filePath: string): ScriptFile | undefined => {
    const cached = cache.get(filePath)

    if (cached) return cached
    if (!/\.[cm]?js$/iu.test(filePath)) return undefined

    try {
      const file = realpathSync(resolve(root, filePath))

      if (!isFileInDirectory(file, root) || !statSync(file).isFile()) return undefined

      const bytes = readFileSync(file)
      const script = { bytes: bytes.length, imports: staticImports(bytes.toString('utf8')) }

      cache.set(filePath, script)

      return script
    } catch {
      return undefined
    }
  }

  return (pageUrl: URL, references: readonly string[], modules: readonly string[]) => {
    const pending = new Map<string, URL>()
    const unresolved = new Set<string>()
    const external = new Set<string>()
    const scripts: { filePath: string; bytes: number }[] = []

    const enqueue = (reference: string, parent: URL) => {
      const url = URL.parse(reference, parent)

      if (!url || !reference) {
        unresolved.add('Invalid script URL')

        return
      }

      if (url.origin !== origin) {
        external.add(url.href)

        return
      }

      try {
        const path = decodeURIComponent(url.pathname)
        const filePath = path.slice(prefix.length)

        if (!path.startsWith(prefix) || !isFileInDirectory(resolve(root, filePath), root)) {
          unresolved.add(url.pathname)

          return
        }

        pending.set(filePath, url)
      } catch {
        unresolved.add(url.pathname)
      }
    }

    for (const reference of references) enqueue(reference, pageUrl)

    for (const source of modules) {
      const imports = staticImports(source)

      if (!imports) unresolved.add('Inline module')

      for (const specifier of imports ?? []) enqueue(specifier, pageUrl)
    }

    for (const [filePath, url] of pending) {
      const script = readScript(filePath)

      if (!script?.imports) unresolved.add(filePath)
      if (!script) continue

      scripts.push({ filePath, bytes: script.bytes })

      for (const specifier of script.imports ?? []) enqueue(specifier, url)
    }

    return {
      scripts: scripts.sort(
        (first, second) => second.bytes - first.bytes || first.filePath.localeCompare(second.filePath)
      ),
      unresolvedScripts: [...unresolved].sort(),
      externalScriptCount: external.size
    }
  }
}
