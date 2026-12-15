import { init } from 'es-module-lexer'

import { BYTES_PER_KILOBYTE, DEFAULT_EAGER_ISLAND_LIMIT } from '../constants.js'
import type { BuildOptions } from '../utils/get-build-settings.js'
import { getHtmlElements } from '../utils/get-html-elements.js'
import { getPageUrl } from '../utils/get-page-url.js'
import { type Build, openBuild } from '../utils/open-build.js'

import { createBuildScripts } from './build-scripts.js'

export interface IslandsOptions extends BuildOptions {
  readonly maxEager?: number
  readonly maxJsKb?: number
}

interface Island {
  readonly component: string
  readonly directive: string
}

interface BuiltPage {
  readonly filePath: string
  readonly islandCount: number
  readonly eagerCount: number
  readonly directives: Record<string, number>
  readonly islands: Island[]
  readonly inlineJsBytes: number
  readonly jsBytes: number
  readonly scripts: { filePath: string; bytes: number }[]
  readonly unresolvedScripts: string[]
  readonly externalScriptCount: number
  readonly violations: string[]
}

export interface IslandsReport {
  readonly pages: BuiltPage[]
  readonly islandCount: number
}

const SCRIPT_TYPES = new Set([
  '',
  'module',
  'text/javascript',
  'application/javascript',
  'text/ecmascript',
  'application/ecmascript'
])

const inspectHtml = (elements: ReturnType<typeof getHtmlElements>, pageUrl: URL) => {
  const base = elements.find(
    element => element.tagName === 'base' && element.attrs.some(attribute => attribute.name === 'href')
  )
  const baseHref = base?.attrs.find(attribute => attribute.name === 'href')?.value
  const urlBase = baseHref ? (URL.parse(baseHref, pageUrl) ?? pageUrl) : pageUrl
  const references: string[] = []
  const modules: string[] = []
  const islands: Island[] = []
  let inlineJsBytes = 0

  for (const node of elements) {
    if (!['astro-island', 'script', 'link'].includes(node.tagName)) continue

    const attributes = new Map(node.attrs.map(attribute => [attribute.name, attribute.value]))

    if (node.tagName === 'astro-island') {
      const component = attributes.get('component-url')
      const directive = attributes.get('client')

      if (!component || !directive) continue

      const url = URL.parse(component, urlBase)

      islands.push({ component: url?.origin === pageUrl.origin ? url.pathname : 'external', directive })

      for (const name of ['component-url', 'renderer-url', 'before-hydration-url']) {
        const value = attributes.get(name)

        if (value) references.push(value)
      }
    } else if (node.tagName === 'link') {
      const href = attributes.get('href')

      if (href && attributes.get('rel')?.toLowerCase().split(/\s+/u).includes('modulepreload')) references.push(href)
    } else {
      const type = attributes.get('type')?.split(';')[0]?.trim().toLowerCase() ?? ''

      if (!SCRIPT_TYPES.has(type)) continue

      const src = attributes.get('src')

      if (src) {
        references.push(src)
      } else {
        const source = node.childNodes.map(child => ('value' in child ? child.value : '')).join('')

        inlineJsBytes += Buffer.byteLength(source)
        if (type === 'module') modules.push(source)
      }
    }
  }

  return { references, modules, islands, inlineJsBytes, urlBase }
}

export const analyzeIslands = async (directory: string, options: IslandsOptions = {}): Promise<IslandsReport> => {
  const build = await openBuild(directory, options)
  const audit = await createIslandsAudit(build, options)
  for (const file of build.pages) {
    if (!build.isExcluded(file)) audit.inspect(file, getHtmlElements(build.read(file)), getPageUrl(file, build))
  }
  return audit.report()
}

export const createIslandsAudit = async (build: Build, options: IslandsOptions) => {
  await init()
  const resolveScripts = createBuildScripts(build.root, build.base, build.origin)
  const pages: BuiltPage[] = []
  const inspect = (filePath: string, elements: ReturnType<typeof getHtmlElements>, pageUrl: URL) => {
    const { references, modules, islands, inlineJsBytes, urlBase } = inspectHtml(elements, pageUrl)
    const assets = resolveScripts(urlBase, references, modules)
    const jsBytes = assets.scripts.reduce((sum, script) => sum + script.bytes, inlineJsBytes)
    const groups = Map.groupBy(islands, island => island.directive)
    const directives = Object.fromEntries([...groups].map(([directive, items]) => [directive, items.length]))
    const eagerCount = (directives.load ?? 0) + (directives.only ?? 0)
    const violations: string[] = []

    if (options.maxEager !== undefined && eagerCount > options.maxEager) {
      violations.push(`${eagerCount} eager islands exceed the limit of ${options.maxEager}.`)
    }
    if (options.maxJsKb !== undefined) {
      if (jsBytes > options.maxJsKb * BYTES_PER_KILOBYTE)
        violations.push(`Local JavaScript exceeds ${options.maxJsKb} kB.`)
      if (assets.unresolvedScripts.length)
        violations.push('Cannot verify the JavaScript budget with unresolved local scripts.')
    }

    pages.push({
      filePath,
      islandCount: islands.length,
      eagerCount,
      directives,
      islands,
      inlineJsBytes,
      jsBytes,
      ...assets,
      violations
    })
  }
  const report = (): IslandsReport => {
    pages.sort((first, second) => second.jsBytes - first.jsBytes || first.filePath.localeCompare(second.filePath))

    return { pages, islandCount: pages.reduce((total, page) => total + page.islandCount, 0) }
  }
  return { inspect, report }
}

export const formatIslands = (report: IslandsReport): string => {
  const lines = [
    `${report.pages.length} pages · ${report.islandCount} islands · uncompressed local JavaScript per page`
  ]

  for (const page of report.pages) {
    lines.push('', `${page.filePath} · ${page.jsBytes} bytes · ${page.eagerCount} eager`)
    for (const island of page.islands) lines.push(`  client:${island.directive}  ${island.component}`)
    if (page.eagerCount > DEFAULT_EAGER_ISLAND_LIMIT)
      lines.push('  Review client:load and client:only. Consider client:visible for below-the-fold islands.')
    if (page.scripts.length)
      lines.push(`  Largest module  ${page.scripts[0]?.filePath} (${page.scripts[0]?.bytes} bytes)`)
    if (page.externalScriptCount) lines.push(`  External scripts excluded  ${page.externalScriptCount}`)
    if (page.unresolvedScripts.length) lines.push(`  Unresolved  ${page.unresolvedScripts.join(', ')}`)
    for (const violation of page.violations) lines.push(`  FAIL  ${violation}`)
  }

  return lines.join('\n')
}
