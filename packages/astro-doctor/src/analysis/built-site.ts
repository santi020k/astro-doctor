import { DEFAULT_DIAGNOSTIC_LINE_NUMBER, MAX_CONSOLE_ISSUE_GROUPS } from '../constants.js'
import type { Severity } from '../types.js'
import { getBuildPath } from '../utils/get-build-path.js'
import type { BuildOptions as SiteOptions } from '../utils/get-build-settings.js'
import { getHtmlElements } from '../utils/get-html-elements.js'
import { getPageUrl } from '../utils/get-page-url.js'
import { getSrcsetUrls } from '../utils/get-srcset-urls.js'
import { type Build, openBuild } from '../utils/open-build.js'
import { readRedirects } from './redirects.js'

export type { SiteOptions }

export interface SiteIssue {
  readonly code: string
  readonly severity: Severity
  readonly message: string
  readonly filePath: string
  readonly line?: number
  readonly column?: number
  readonly target?: string
}

export interface SiteReport {
  readonly pageCount: number
  readonly issues: readonly SiteIssue[]
  readonly externalChecked?: number
  readonly externalSkipped?: number
  readonly suggestedBase?: string
}

interface PageReference {
  readonly kind: 'link' | 'asset' | 'redirect'
  readonly value: string
  readonly line: number
}

interface Metadata {
  readonly key: string
  readonly value: string
  readonly line: number
}

export interface SitePage {
  readonly filePath: string
  readonly url: URL
  readonly location: URL
  readonly jsonLd: readonly { value: string; line: number }[]
  readonly ignored: boolean
  readonly duplicateIds: readonly { value: string; line: number }[]
  readonly anchors: ReadonlySet<string>
  readonly references: readonly PageReference[]
  readonly metadata: readonly Metadata[]
  readonly excluded: boolean
}

export interface BuiltSite extends ReturnType<typeof readRedirects> {
  readonly base: string
  readonly isExcluded: (path: string) => boolean
  readonly origin: string
  readonly server: boolean
  readonly files: ReadonlySet<string>
  readonly pages: ReadonlyMap<string, SitePage>
  readonly read: (filePath: string) => string
  readonly lookup: (url: URL) => string | undefined
}

const RESOURCE_REL = new Set(['stylesheet', 'icon', 'apple-touch-icon', 'modulepreload', 'preload', 'manifest'])
const RESOURCE_TAGS = new Set(['img', 'script', 'audio', 'video', 'source', 'track', 'embed', 'input'])

const readPage = (
  filePath: string,
  elements: ReturnType<typeof getHtmlElements>,
  documentUrl: URL,
  mode: 'links' | 'seo' | 'audit',
  ignored: boolean
): SitePage => {
  const jsonLd: { value: string; line: number }[] = []
  const ids = new Set<string>()
  const duplicateIds: { value: string; line: number }[] = []
  const anchors = new Set<string>()
  const references: PageReference[] = []
  const metadata: Metadata[] = []
  let baseUrl: URL | undefined
  let excluded = /(?:^|\/)(?:404|500)(?:\/index)?\.html$/u.test(filePath)

  for (const element of elements) {
    const { tagName, parentNode } = element
    const line = element.sourceCodeLocation?.startLine ?? DEFAULT_DIAGNOSTIC_LINE_NUMBER
    const attributes = new Map(element.attrs.map(attribute => [attribute.name, attribute.value.trim()]))
    const href = attributes.get('href')
    const name = attributes.get('name')
    const relations = attributes.get('rel')?.toLowerCase().split(/\s+/u) ?? []
    const inHead = parentNode && 'tagName' in parentNode && parentNode.tagName === 'head'

    if (tagName === 'base' && href !== undefined && !baseUrl) baseUrl = URL.parse(href, documentUrl) ?? documentUrl
    if (tagName === 'meta' && inHead) {
      const content = attributes.get('content') ?? ''
      const key = (attributes.get('property') ?? name ?? '').toLowerCase()

      if (
        key === 'robots' &&
        content
          .toLowerCase()
          .split(/[\s,]+/u)
          .some(value => value === 'noindex' || value === 'none')
      )
        excluded = true

      if (attributes.get('http-equiv')?.toLowerCase() === 'refresh') {
        const target = /^\d+(?:\.\d+)?\s*;\s*(?:url\s*=\s*)?(.+)$/iu.exec(content)?.[1]

        if (target) {
          excluded = true
          references.push({ kind: 'redirect', line, value: target.replace(/^(['"])(.*)\1$/u, '$2') })
        }
      }
      if (mode !== 'links' && (key === 'description' || key === 'draft' || key.startsWith('og:')))
        metadata.push({ key, value: content, line })
    }

    if (mode !== 'links') {
      const text = () =>
        element.childNodes
          .map(child => ('value' in child ? child.value : ''))
          .join('')
          .trim()
      if (tagName === 'script' && attributes.get('type')?.split(';')[0]?.trim().toLowerCase() === 'application/ld+json')
        jsonLd.push({ value: text(), line })
      if (inHead && tagName === 'title') metadata.push({ key: 'title', value: text(), line })
      if (inHead && tagName === 'link' && relations.includes('canonical'))
        metadata.push({ key: 'canonical', value: href ?? '', line })
      if (mode === 'seo') continue
    }

    const id = attributes.get('id')
    if (id) {
      if (ids.has(id)) duplicateIds.push({ value: id, line })
      ids.add(id)
      anchors.add(id)
    }
    if (tagName === 'a' && name) anchors.add(name)
    const link = tagName === 'iframe' ? attributes.get('src') : href
    if (link && ['a', 'area', 'iframe'].includes(tagName)) references.push({ kind: 'link', value: link, line })
    const asset = (value: string | undefined) => {
      if (value) references.push({ kind: 'asset', value, line })
    }

    if (RESOURCE_TAGS.has(tagName)) asset(attributes.get('src'))
    if (tagName === 'link' && relations.some(relation => RESOURCE_REL.has(relation))) asset(href)
    if (tagName === 'video') asset(attributes.get('poster'))
    if (tagName === 'object') asset(attributes.get('data'))
    if (tagName === 'astro-island') {
      for (const key of ['component-url', 'renderer-url', 'before-hydration-url']) asset(attributes.get(key))
    }
    const srcset = tagName === 'link' ? attributes.get('imagesrcset') : attributes.get('srcset')
    if (srcset && ['img', 'source', 'link'].includes(tagName)) {
      for (const url of getSrcsetUrls(srcset)) asset(url)
    }
  }

  return {
    filePath,
    location: documentUrl,
    url: baseUrl ?? documentUrl,
    anchors,
    references,
    metadata,
    excluded,
    ignored,
    jsonLd,
    duplicateIds
  }
}

export const indexBuiltSite = (
  build: Build,
  mode: 'links' | 'seo' | 'audit',
  inspect?: (filePath: string, elements: ReturnType<typeof getHtmlElements>, url: URL) => void
): BuiltSite => {
  const { origin, server, isExcluded } = build
  const pages = new Map<string, SitePage>()

  for (const path of build.pages) {
    const url = getPageUrl(path, build)
    const elements = getHtmlElements(build.read(path), true)
    const page = readPage(path, elements, url, mode, isExcluded(path))
    pages.set(path, page)
    if (!page.ignored) inspect?.(path, elements, page.location)
  }

  return {
    origin,
    server,
    pages,
    base: build.base,
    isExcluded,
    ...readRedirects(build.files.has('_redirects') ? build.read('_redirects') : '', origin),
    files: build.files,
    read: build.read,
    lookup: url => getBuildPath(url, build.base, build.files)
  }
}

export const readBuiltSite = async (
  directory: string,
  options: SiteOptions,
  mode: 'links' | 'seo'
): Promise<BuiltSite> => indexBuiltSite(await openBuild(directory, options, true), mode)

export const formatSiteReport = (report: SiteReport): string => {
  const errors = report.issues.filter(issue => issue.severity === 'error').length
  const external = report.externalChecked ? ` · ${report.externalChecked} external URLs checked` : ''
  const lines = [`${report.pageCount} pages · ${errors} errors · ${report.issues.length - errors} warnings${external}`]

  if (report.externalSkipped)
    lines.push(`${report.externalSkipped} allowed external sitemap entries skipped (unverified)`)
  if (report.suggestedBase)
    lines.push(`Many missing paths resolve with --base ${report.suggestedBase}. Verify the deployment path and rerun.`)

  const grouped = Map.groupBy(report.issues, issue =>
    JSON.stringify([issue.code, issue.target ?? issue.filePath, issue.message])
  )
  for (const group of [...grouped.values()].slice(0, MAX_CONSOLE_ISSUE_GROUPS)) {
    const issue = group[0]
    if (!issue) continue
    const location = issue.line ? `${issue.filePath}:${issue.line}` : issue.filePath
    const count = group.length > 1 ? ` (${group.length} occurrences)` : ''
    lines.push(
      `${location}  ${issue.severity}  ${issue.code}  ${issue.message}${issue.target ? `  ${issue.target}` : ''}${count}`
    )
  }
  if (grouped.size < report.issues.length || grouped.size > MAX_CONSOLE_ISSUE_GROUPS)
    lines.push('Showing representative locations. Use --json for all findings.')
  return lines.join('\n')
}
