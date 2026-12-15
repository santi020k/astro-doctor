import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

import { glob } from 'glob'

import { type BuildOptions, getBuildSettings } from './get-build-settings.js'
import { isFileInDirectory } from './is-file-in-directory.js'

export const openBuild = async (directory: string, options: BuildOptions, includeAssets = false) => {
  const { output, base, origin, server, isExcluded } = getBuildSettings(directory, options)
  if (!origin) throw new Error('Provide an absolute HTTP or HTTPS URL with --site.')
  if (!base.startsWith('/') || base.startsWith('//') || /[?#\\]/u.test(base))
    throw new Error('Use a base path such as /blog/.')

  if (!existsSync(output)) throw new Error(`No build found at ${output}. Run astro build or set --out-dir.`)

  const root = realpathSync(output)
  const entries = await glob(includeAssets ? '**/*' : '**/*.html', {
    cwd: root,
    nodir: true,
    dot: includeAssets,
    withFileTypes: true,
    ignore: '**/node_modules/**'
  })
  const files = new Set<string>()

  for (const entry of entries) {
    const filePath = entry.relativePosix()
    if (entry.isFile()) {
      files.add(filePath)
    } else if (entry.isSymbolicLink() && existsSync(resolve(root, filePath))) {
      const target = realpathSync(resolve(root, filePath))

      if (isFileInDirectory(target, root) && statSync(target).isFile()) files.add(filePath)
      else if (filePath.endsWith('.html')) throw new Error(`Invalid HTML file in build directory: ${filePath}`)
    }
  }

  const pages = [...files].filter(file => file.endsWith('.html')).sort()

  if (!pages.length)
    throw new Error('No HTML pages found. Build static routes first or try runtime for a server-rendered page.')

  const read = (filePath: string) => {
    const file = realpathSync(resolve(root, filePath))
    if (!files.has(filePath) || !isFileInDirectory(file, root) || !statSync(file).isFile())
      throw new Error(`Invalid file in build directory: ${filePath}`)

    return readFileSync(file, 'utf8')
  }

  return { root, origin, server, isExcluded, base: base.endsWith('/') ? base : `${base}/`, files, pages, read }
}

export interface Build extends Awaited<ReturnType<typeof openBuild>> {}
