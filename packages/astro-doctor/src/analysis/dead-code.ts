import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

import { parseJSON5 } from 'confbox'
import { glob } from 'glob'

import { buildIgnorePatterns } from '../scanner/file-discovery.js'
import { createReferenceResolver } from '../utils/create-reference-resolver.js'
import { getSourceReferences } from '../utils/get-source-references.js'
import { getStaticConfigValue } from '../utils/get-static-config-value.js'
import { isPlainObject } from '../utils/is-plain-object.js'
import { parseStaticConfig } from '../utils/parse-static-config.js'

interface UnusedFile {
  readonly filePath: string
  readonly kind: 'component' | 'layout' | 'asset'
}

export interface DeadCodeReport {
  readonly fileCount: number
  readonly entryCount: number
  readonly candidateCount: number
  readonly unused: readonly UnusedFile[]
  readonly skippedFiles: readonly string[]
  readonly dynamicFiles: readonly string[]
}

const COMPONENT_PATTERN = /\.(?:astro|[jt]sx|svelte|vue|mdx)$/u
const ASSET_PATTERN = /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp|woff2?|ttf|otf|mp[34]|wav|ogg|webm|pdf)$/iu
const SOURCE_PATTERN = /\.(?:astro|[cm]?[jt]sx?|vue|svelte|mdx?|html?|json|webmanifest|ya?ml|s?css|less|sass)$/iu
const CONFIG_PATTERN = /^astro\.config\.[cm]?[jt]s$/u
const ENTRY_PATTERN =
  /^(?:pages\/|content\/|actions\/index\.|(?:content\.config|middleware(?:\/index)?|index)\.[cm]?[jt]sx?$)/u

const collectPackageTargets = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(collectPackageTargets)

  return isPlainObject(value) ? Object.values(value).flatMap(collectPackageTargets) : []
}

export const analyzeDeadCode = async (directory: string, ignore: readonly string[] = []): Promise<DeadCodeReport> => {
  const entries = await glob('**/*', {
    cwd: directory,
    withFileTypes: true,
    ignore: buildIgnorePatterns(ignore)
  })
  const files = new Set(
    entries
      .filter(entry => entry.isFile())
      .map(entry => entry.relativePosix())
      .sort()
  )
  const read = (file: string): string => readFileSync(join(directory, file), 'utf8')
  const readJson = (file: string): Record<string, unknown> => {
    if (!files.has(file)) return {}

    const parsed: unknown = parseJSON5(read(file))

    return isPlainObject(parsed) ? parsed : {}
  }

  const configFile = [...files].find(file => CONFIG_PATTERN.test(file))
  const config = configFile ? parseStaticConfig(configFile, read(configFile)) : undefined
  const setting = (key: string, fallback: string) =>
    config ? (getStaticConfigValue(config, key, fallback) ?? fallback) : fallback
  const directoryPrefix = (path: string) => posix.join(path, '/').replace(/^\.\//u, '')
  const sourceDirectory = directoryPrefix(setting('srcDir', 'src'))
  const publicDirectory = directoryPrefix(setting('publicDir', 'public'))
  const fetchFile = posix.join(sourceDirectory, setting('fetchFile', 'fetch')).replace(/\.[cm]?[tj]s$/u, '')
  const { resolvePath, resolveGlob } = createReferenceResolver({
    files,
    publicDirectory,
    base: setting('base', '/'),
    compilerOptions: readJson(files.has('tsconfig.json') ? 'tsconfig.json' : 'jsconfig.json').compilerOptions
  })
  const candidates: UnusedFile[] = []
  const roots = new Set<string>()

  for (const filePath of files) {
    const localPath = filePath.startsWith(sourceDirectory) ? filePath.slice(sourceDirectory.length) : ''
    const publicPath = filePath.startsWith(publicDirectory) ? filePath.slice(publicDirectory.length) : ''

    if (COMPONENT_PATTERN.test(filePath)) {
      if (localPath.startsWith('components/')) candidates.push({ filePath, kind: 'component' })
      if (localPath.startsWith('layouts/')) candidates.push({ filePath, kind: 'layout' })
    }

    if (
      (localPath.startsWith('assets/') || publicPath) &&
      ASSET_PATTERN.test(filePath) &&
      publicPath !== 'favicon.ico'
    ) {
      candidates.push({ filePath, kind: 'asset' })
    }

    if (
      SOURCE_PATTERN.test(filePath) &&
      (ENTRY_PATTERN.test(localPath) ||
        filePath.replace(/\.[cm]?[tj]s$/u, '') === fetchFile ||
        /\.(?:html?|webmanifest)$/iu.test(publicPath))
    ) {
      roots.add(filePath)
    }
  }

  const manifest = readJson('package.json')
  const packageTargets = collectPackageTargets([manifest.exports, manifest.main, manifest.module])

  for (const target of packageTargets) {
    const matches = target.includes('*') ? resolveGlob('package.json', [target]) : resolvePath('package.json', target)

    for (const match of matches) roots.add(match)
  }

  const reachable = new Set(roots)
  const dynamicFiles: string[] = []
  const skippedFiles: string[] = []

  if (configFile) reachable.add(configFile)

  for (const source of reachable) {
    if (!SOURCE_PATTERN.test(source)) continue

    let references: ReturnType<typeof getSourceReferences>

    try {
      references = getSourceReferences(source, read(source))
    } catch {
      skippedFiles.push(source)
      continue
    }

    if (references.dynamic) dynamicFiles.push(source)

    for (const reference of references.paths) {
      for (const target of resolvePath(source, reference)) reachable.add(target)
    }

    for (const patterns of references.globs) {
      for (const target of resolveGlob(source, patterns)) reachable.add(target)
    }
  }

  return {
    fileCount: files.size,
    entryCount: roots.size,
    candidateCount: candidates.length,
    unused: roots.size ? candidates.filter(candidate => !reachable.has(candidate.filePath)) : [],
    dynamicFiles: dynamicFiles.sort(),
    skippedFiles: skippedFiles.sort()
  }
}

export const formatDeadCode = (report: DeadCodeReport): string => {
  const lines = [
    `Astro Doctor · Entry points (${report.entryCount}) · Candidates (${report.candidateCount})`,
    report.entryCount
      ? `Potentially unused files (${report.unused.length})`
      : 'No entry points found. No unused files inferred.'
  ]

  for (const file of report.unused) lines.push(`  ${file.kind}  ${file.filePath}`)

  if (report.dynamicFiles.length) {
    lines.push('', 'Dynamic paths may hide references. Check these files before removing anything.')
    for (const file of report.dynamicFiles) lines.push(`  ${file}`)
  }

  if (report.skippedFiles.length) {
    lines.push('', 'Results are incomplete. Astro Doctor could not read or parse these files.')
    for (const file of report.skippedFiles) lines.push(`  ${file}`)
  }

  return lines.join('\n')
}
