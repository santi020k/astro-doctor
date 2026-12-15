import { parseJsonLd } from '../utils/parse-json-ld.js'
import { parseWebUrl } from '../utils/parse-web-url.js'
import { resolveSeoTarget } from '../utils/resolve-seo-target.js'

import {
  type BuiltSite,
  readBuiltSite,
  type SiteIssue,
  type SiteOptions,
  type SitePage,
  type SiteReport
} from './built-site.js'
import { auditSitemaps, type CanonicalPage, type SitemapOptions } from './sitemaps.js'

export interface SeoOptions extends SiteOptions, SitemapOptions {
  readonly requireJsonLd?: boolean
}

interface MetadataAudit {
  readonly seen: Map<string, string>
  readonly canonicals: Map<string, CanonicalPage>
  readonly issues: SiteIssue[]
  readonly options: SeoOptions
}

const checkJsonLd = (page: SitePage, canonical: URL | undefined, issues: SiteIssue[]) => {
  const { filePath, jsonLd } = page
  if (!jsonLd.length) {
    issues.push({
      filePath,
      severity: 'error',
      code: 'missing-json-ld',
      message: 'Add JSON-LD structured data for this page.'
    })
    return
  }

  let matches = false
  let validLine: number | undefined
  for (const { value, line } of jsonLd) {
    const urls = parseJsonLd(value)
    if (!urls) {
      issues.push({
        filePath,
        line,
        severity: 'error',
        code: 'invalid-json-ld',
        message: 'Provide valid JSON-LD as a nonempty object or array of objects.'
      })
      continue
    }
    validLine ??= line
    if (canonical && urls.has(canonical.href)) matches = true
  }
  if (canonical && validLine && !matches) {
    issues.push({
      filePath,
      line: validLine,
      severity: 'error',
      code: 'conflicting-json-ld-url',
      message: 'Include the canonical page URL in a JSON-LD url, @id or mainEntityOfPage field.'
    })
  }
}

const checkCanonical = (site: BuiltSite, canonical: CanonicalPage, audit: MetadataAudit) => {
  const { filePath, line, url } = canonical
  const { canonicals, issues } = audit
  const previous = canonicals.get(url.href)
  if (previous) {
    issues.push({
      filePath,
      line,
      severity: 'warning',
      code: 'duplicate-canonical',
      message: `This canonical URL also appears in ${previous.filePath}.`
    })
  } else {
    canonicals.set(url.href, canonical)
  }

  if (url.origin !== site.origin || site.isExcluded(url.pathname)) return
  const { path, redirect } = resolveSeoTarget(site, url)
  if (redirect || !path || !site.pages.has(path)) {
    issues.push({
      filePath,
      line,
      severity: site.server && !redirect ? 'warning' : 'error',
      target: url.pathname,
      code: redirect ? 'redirected-canonical' : 'broken-canonical',
      message: redirect ? 'Use the final URL as the canonical.' : 'Canonical URL has no matching page in the build.'
    })
  }
}

const checkMetadata = (site: BuiltSite, page: SitePage, audit: MetadataAudit) => {
  const { issues, seen, options } = audit
  const { filePath, metadata } = page
  const fields = Map.groupBy(metadata, field => field.key)
  const get = (key: string) => fields.get(key)?.[0]
  const canonical = parseWebUrl(get('canonical')?.value ?? '')

  if (/(?:^|\/)drafts?(?:\/|\.html$)/iu.test(filePath) || /^(?:true|yes|1)$/iu.test(get('draft')?.value ?? '')) {
    issues.push({
      filePath,
      code: 'indexable-draft',
      severity: 'warning',
      message: 'This page appears to be a draft. Exclude it from the build or add noindex.'
    })
  }

  for (const key of ['title', 'description', 'canonical']) {
    const field = get(key)
    const severity = key === 'description' ? 'warning' : 'error'
    if ((fields.get(key)?.length ?? 0) > 1) {
      issues.push({
        filePath,
        line: field?.line,
        severity,
        code: `duplicate-${key}`,
        message: `Keep one ${key} in the document head.`
      })
    }
    if (!field?.value) {
      issues.push({
        filePath,
        severity:
          key === 'title' || (key === 'canonical' && (options.requireSitemapCoverage || options.requireJsonLd))
            ? 'error'
            : 'warning',
        code: `missing-${key}`,
        message: `Add a nonempty ${key} to the document head.`
      })
      continue
    }

    if (key === 'canonical') {
      if (!canonical || canonical.hash) {
        issues.push({
          filePath,
          line: field.line,
          severity: 'error',
          code: 'invalid-canonical',
          message: 'Use an absolute HTTP or HTTPS canonical URL without a fragment.'
        })
      } else checkCanonical(site, { filePath, line: field.line, url: canonical }, audit)
      continue
    }

    const identity = `${key}/${field.value.replaceAll(/\s+/gu, ' ').toLowerCase()}`
    const previous = seen.get(identity)
    if (previous) {
      issues.push({
        filePath,
        line: field.line,
        severity: 'warning',
        code: `duplicate-${key}`,
        message: `This ${key} also appears in ${previous}.`
      })
    } else {
      seen.set(identity, filePath)
    }
  }

  const missing = ['og:title', 'og:type', 'og:image', 'og:url'].filter(key => !get(key)?.value)
  if (missing.length) {
    issues.push({
      filePath,
      severity: 'warning',
      code: 'missing-open-graph',
      message: `Add Open Graph metadata for ${missing.join(', ')}.`
    })
  }

  for (const key of ['og:image', 'og:url']) {
    const field = get(key)
    if (!field?.value) continue
    const url = parseWebUrl(field.value)
    if (!url) {
      issues.push({
        filePath,
        line: field.line,
        severity: 'warning',
        code: 'invalid-open-graph',
        message: `Use an absolute HTTP or HTTPS URL for ${key}.`
      })
    } else if (key === 'og:image' && url.origin === site.origin && !resolveSeoTarget(site, url).path) {
      issues.push({
        filePath,
        line: field.line,
        severity: 'warning',
        code: 'missing-og-image',
        target: url.pathname,
        message: 'Open Graph image missing from the build.'
      })
    } else if (key === 'og:url' && canonical && url.href !== canonical.href) {
      issues.push({
        filePath,
        line: field.line,
        severity: 'warning',
        code: 'conflicting-og-url',
        message: 'Check why og:url differs from the canonical URL.'
      })
    }
  }
  if (options.requireJsonLd) checkJsonLd(page, canonical, issues)
}

export const auditSeo = (site: BuiltSite, options: SeoOptions = {}): SiteReport => {
  const audit: MetadataAudit = { issues: [], seen: new Map(), canonicals: new Map(), options }
  let pageCount = 0
  for (const page of site.pages.values()) {
    if (page.ignored) continue
    pageCount++
    if (!page.excluded && !resolveSeoTarget(site, page.location).redirect) checkMetadata(site, page, audit)
  }

  const { issues, externalSkipped } = auditSitemaps(site, options, audit.canonicals)
  return { pageCount, issues: [...audit.issues, ...issues], externalSkipped }
}

export const analyzeSeo = async (directory: string, options: SeoOptions = {}): Promise<SiteReport> =>
  auditSeo(await readBuiltSite(directory, options, 'seo'), options)
