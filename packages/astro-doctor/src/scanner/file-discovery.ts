import { statSync } from 'node:fs'
import { isAbsolute, matchesGlob, relative, resolve } from 'node:path'

import { glob } from 'glob'

import { isFileInDirectory } from '../utils/is-file-in-directory.js'

const DEFAULT_IGNORED_DIRECTORIES = ['node_modules', 'dist', '.astro', '.turbo', 'coverage']
const ASTRO_FILE_EXTENSION = '.astro'
const ASTRO_FILE_GLOB = '**/*.astro'

export const buildIgnorePatterns = (extraIgnore: readonly string[] = []): string[] => [
  ...DEFAULT_IGNORED_DIRECTORIES.map(directory => `**/${directory}/**`),
  ...extraIgnore
]

const toAbsolutePath = (rootDirectory: string, filePath: string): string =>
  isAbsolute(filePath) ? filePath : resolve(rootDirectory, filePath)

export const discoverAstroFiles = async (rootDirectory: string, ignore: readonly string[] = []): Promise<string[]> => {
  const discoveredFiles = await glob(ASTRO_FILE_GLOB, {
    cwd: rootDirectory,
    absolute: true,
    nodir: true,
    ignore: buildIgnorePatterns(ignore)
  })

  return discoveredFiles.sort()
}

export const resolveAstroFiles = (
  rootDirectory: string,
  filePaths: readonly string[],
  ignore: readonly string[] = []
): string[] => {
  const patterns = buildIgnorePatterns(ignore)
  const selected = new Set<string>()
  for (const file of filePaths) {
    if (!file.endsWith(ASTRO_FILE_EXTENSION)) continue
    const absolutePath = toAbsolutePath(rootDirectory, file)
    if (!isFileInDirectory(absolutePath, rootDirectory)) continue
    const projectPath = relative(rootDirectory, absolutePath).replaceAll('\\', '/')
    if (!matchesGlob(projectPath, ASTRO_FILE_GLOB)) continue
    if (patterns.some(pattern => matchesGlob(isAbsolute(pattern) ? absolutePath : projectPath, pattern))) continue
    if (statSync(absolutePath, { throwIfNoEntry: false })?.isFile()) selected.add(absolutePath)
  }
  return [...selected].sort()
}
