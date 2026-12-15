import { getSitemapOrigins } from '../utils/get-sitemap-origins.js'
import { parseRobots } from '../utils/parse-robots.js'
import { parseSitemap } from '../utils/parse-sitemap.js'
import { parseWebUrl } from '../utils/parse-web-url.js'
import { resolveSeoTarget } from '../utils/resolve-seo-target.js'

import { BUILD_ORIGIN } from './build-scripts.js'
import type { BuiltSite, SiteIssue } from './built-site.js'

export interface SitemapOptions {
  readonly sitemapOrigins?: readonly string[]
  readonly requireSitemapCoverage?: boolean
}

export interface CanonicalPage {
  readonly filePath: string
  readonly line: number
  readonly url: URL
}

export const auditSitemaps = (
  site: BuiltSite,
  options: SitemapOptions,
  canonicals: ReadonlyMap<string, CanonicalPage>
) => {
  const issues: SiteIssue[] = []
  const allowed = getSitemapOrigins(options.sitemapOrigins)
  const isLocal = (url: URL) => url.origin === site.origin || (site.origin === BUILD_ORIGIN && !allowed.has(url.origin))
  const listed = new Set<string>()
  let externalSkipped = 0
  const robotsFile = 'robots.txt'
  const hasRobots = site.files.has(robotsFile)
  const robots = parseRobots(hasRobots ? site.read(robotsFile) : '')
  const maps = new Set([...site.files].filter(file => /(?:^|[/-])sitemap(?:[-.][^/]*)?\.xml$/iu.test(file)).sort())

  if (!hasRobots) {
    issues.push({
      code: 'missing-robots',
      severity: 'warning',
      filePath: robotsFile,
      message: 'No robots.txt in this build.'
    })
  } else if (!robots.sitemaps.length && maps.size) {
    issues.push({
      code: 'missing-sitemap-reference',
      severity: 'warning',
      filePath: robotsFile,
      message: 'Consider listing your sitemap URL in robots.txt.'
    })
  }

  const readLocation = (filePath: string, line: number, value: string, reference: boolean): URL | undefined => {
    const url = parseWebUrl(value)
    if (!url || value.includes('#')) {
      issues.push({
        filePath,
        line,
        severity: 'error',
        code: reference ? 'invalid-sitemap-reference' : 'invalid-sitemap-url',
        message: `Use an absolute ${reference ? 'sitemap' : 'page'} URL without a fragment.`
      })
      return undefined
    }
    if (isLocal(url)) return url
    if (allowed.has(url.origin)) externalSkipped++
    else {
      issues.push({
        filePath,
        line,
        severity: 'error',
        code: 'foreign-sitemap-origin',
        target: url.origin,
        message: `For an intentional cross-site sitemap, skip remote entries with --sitemap-origin ${url.origin}.`
      })
    }
    return undefined
  }

  const checkReference = (filePath: string, line: number, value: string) => {
    const url = readLocation(filePath, line, value, true)
    if (!url) return
    const destination = site.resolveRedirect(url)
    const path = destination?.origin === url.origin ? site.lookup(destination) : undefined
    if (path?.endsWith('.xml')) maps.add(path)
    else if (!path?.endsWith('.xml.gz')) {
      issues.push({
        filePath,
        line,
        severity: 'error',
        code: 'broken-sitemap-reference',
        target: url.pathname,
        message: 'Referenced sitemap missing from the build.'
      })
    }
  }

  for (const { line, value } of robots.sitemaps) checkReference(robotsFile, line, value)

  if (!maps.size && !robots.sitemaps.length) {
    issues.push({
      filePath: 'sitemap.xml',
      severity: options.requireSitemapCoverage ? 'error' : 'warning',
      code: 'missing-sitemap',
      message: 'No XML sitemap found. Consider adding @astrojs/sitemap.'
    })
  }

  for (const filePath of maps) {
    const sitemap = parseSitemap(site.read(filePath))
    if (!sitemap) {
      issues.push({
        filePath,
        severity: 'error',
        code: 'invalid-sitemap',
        message: 'Expected a well-formed XML sitemap or sitemap index with entries.'
      })
      continue
    }

    for (const { line, value } of sitemap.entries) {
      if (sitemap.index) {
        checkReference(filePath, line, value)
        continue
      }

      const url = readLocation(filePath, line, value, false)
      if (!url || site.isExcluded(url.pathname)) continue
      const { path, redirect } = resolveSeoTarget(site, url)
      const page = path ? site.pages.get(path) : undefined
      if (page?.ignored) continue
      const location = { filePath, line, target: url.pathname }
      if (redirect || page?.excluded) {
        issues.push({
          ...location,
          severity: 'error',
          code: 'excluded-sitemap-page',
          message: 'Remove this noindex, redirect or error page from the sitemap.'
        })
      } else if (!path) {
        issues.push({
          ...location,
          severity: site.server ? 'warning' : 'error',
          code: 'broken-sitemap-url',
          message: 'Sitemap URL has no matching file in the build.'
        })
      } else if (options.requireSitemapCoverage) {
        if (!canonicals.has(url.href)) {
          issues.push({
            ...location,
            severity: 'error',
            code: 'non-canonical-sitemap-url',
            message: 'This sitemap URL does not match a canonical URL from an indexable page.'
          })
        }
        listed.add(url.href)
      }
      if (robots.blocks(url.pathname + url.search)) {
        issues.push({
          ...location,
          severity: 'warning',
          code: 'blocked-sitemap-page',
          message: 'robots.txt blocks this sitemap URL for general crawlers.'
        })
      }
    }
  }
  if (options.requireSitemapCoverage && (maps.size || robots.sitemaps.length)) {
    for (const { url, line, filePath } of canonicals.values()) {
      if (!isLocal(url) || listed.has(url.href) || site.isExcluded(url.pathname)) continue
      issues.push({
        filePath,
        line,
        target: url.pathname,
        severity: 'error',
        code: 'missing-sitemap-page',
        message: 'Add this canonical URL to your local XML sitemap.'
      })
    }
  }
  return { issues, externalSkipped }
}
