import { existsSync } from 'node:fs'
import { matchesGlob, resolve } from 'node:path'

import { BUILD_ORIGIN } from '../analysis/build-scripts.js'
import { getStaticConfigValue } from './get-static-config-value.js'
import { parseWebUrl } from './parse-web-url.js'
import { readAstroConfig } from './read-astro-config.js'

export interface BuildOptions {
  readonly outDir?: string
  readonly base?: string
  readonly site?: string
  readonly exclude?: readonly string[]
}

export const getBuildSettings = (directory: string, options: BuildOptions = {}) => {
  const configFile = readAstroConfig(directory)
  const config = configFile?.config
  const setting = (key: string) => (config ? getStaticConfigValue(config, key, '') || undefined : undefined)
  const origin = parseWebUrl(options.site ?? setting('site') ?? BUILD_ORIGIN)?.origin

  const output = resolve(directory, options.outDir ?? setting('outDir') ?? 'dist')
  const split =
    !existsSync(resolve(output, 'index.html')) &&
    existsSync(resolve(output, 'server')) &&
    existsSync(resolve(output, 'client'))
  const base = options.base ?? setting('base') ?? '/'
  const patterns = options.exclude?.map(pattern => pattern.replace(/^\.?\//u, ''))
  const exclusions = new Map<string, boolean>()
  const isExcluded = (path: string) => {
    if (!patterns?.length) return false
    const cached = exclusions.get(path)
    if (cached !== undefined) return cached
    const file =
      path.startsWith('/') && path.startsWith(base.endsWith('/') ? base : `${base}/`)
        ? path.slice(base.length).replace(/^\//u, '')
        : path.replace(/^\//u, '')
    const route = file.replace(/(^|\/)index\.html$/u, '$1').replace(/\.html$/u, '')
    const excluded = patterns.some(
      pattern =>
        matchesGlob(file, pattern) || matchesGlob(route, pattern) || matchesGlob(route.replace(/\/$/u, ''), pattern)
    )
    exclusions.set(path, excluded)
    return excluded
  }
  return {
    configPath: configFile?.projectPath,
    origin,
    output: split && !options.outDir ? resolve(output, 'client') : output,
    base,
    server: setting('output') === 'server' || split,
    isExcluded
  }
}
