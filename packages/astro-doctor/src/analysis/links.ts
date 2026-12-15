import { suggestBuildBase } from '../utils/suggest-build-base.js'

import { type BuiltSite, readBuiltSite, type SiteIssue, type SiteOptions, type SiteReport } from './built-site.js'
import { checkExternalLinks } from './external-links.js'

interface LinksOptions extends SiteOptions {
  readonly external?: boolean
}

interface Target {
  readonly filePath: string
  readonly line: number
  readonly target: string
}

interface Redirect extends Target {
  readonly destination: string
}

const hasFragment = (anchors: ReadonlySet<string>, hash: string) => {
  const fragment = hash.slice(1).split(':~:')[0]
  if (!fragment || fragment.toLowerCase() === 'top' || anchors.has(fragment)) return true
  try {
    return anchors.has(decodeURIComponent(fragment))
  } catch {
    return false
  }
}

const checkRedirects = (redirects: ReadonlyMap<string, Redirect>, issues: SiteIssue[]) => {
  const visited = new Set<string>()
  for (const source of redirects.keys()) {
    if (visited.has(source)) continue
    const chain = new Set<string>()
    let file = source

    while (!visited.has(file)) {
      const redirect = redirects.get(file)
      if (!redirect) break
      if (chain.has(file)) {
        issues.push({
          filePath: file,
          line: redirect.line,
          code: 'redirect-loop',
          severity: 'error',
          message: 'Redirect cycle detected. Point the redirect to a final page.',
          target: redirect.target
        })
        break
      }
      chain.add(file)
      file = redirect.destination
    }

    for (const path of chain) visited.add(path)
  }
}

const MISSING_TARGETS = {
  link: { code: 'broken-link', message: 'No page or file at this URL.' },
  asset: { code: 'missing-asset', message: 'Asset missing from the build.' },
  redirect: { code: 'broken-redirect', message: 'Redirect points to a missing destination.' }
}

export const analyzeLinks = async (directory: string, options: LinksOptions = {}): Promise<SiteReport> =>
  auditLinks(await readBuiltSite(directory, options, 'links'), options)

export const auditLinks = async (site: BuiltSite, options: LinksOptions): Promise<SiteReport> => {
  const issues: SiteIssue[] = []
  const redirects = new Map<string, Redirect>()
  const external = new Map<string, Target[]>()
  const fragments: Redirect[] = []

  const inspect = (
    kind: 'link' | 'asset' | 'redirect',
    value: string,
    base: URL,
    location: { filePath: string; line: number }
  ) => {
    const input = URL.parse(value, base)

    if (!input) {
      issues.push({ ...location, severity: 'error', code: 'invalid-url', message: 'Malformed URL.' })
      return
    }
    if (input.protocol !== 'http:' && input.protocol !== 'https:') return
    if (input.origin === site.origin && site.isExcluded(input.pathname)) return
    const url = site.resolveRedirect(input)
    if (!url) {
      issues.push({
        ...location,
        code: 'redirect-loop',
        severity: 'error',
        message: 'Redirect chain is cyclic, invalid or too long.',
        target: input.pathname
      })
      return
    }

    if (url.origin !== site.origin) {
      if (options.external) {
        url.hash = ''
        const sources = external.get(url.href) ?? []
        sources.push({ ...location, target: url.origin + url.pathname })
        external.set(url.href, sources)
      }
      return
    }

    if (site.isExcluded(url.pathname)) return
    const target = url.pathname + url.hash
    const path = site.lookup(url)
    if (!path) {
      if (site.server && kind !== 'asset' && !/\.[^./]+$/u.test(url.pathname)) {
        issues.push({
          ...location,
          target,
          code: 'unverified-route',
          severity: 'warning',
          message: 'No static output for this route. Check whether the server renders it on demand.'
        })
      } else {
        issues.push({ ...location, target, ...MISSING_TARGETS[url === input ? kind : 'redirect'], severity: 'error' })
      }
      return
    }

    if (kind === 'redirect' && location.filePath !== '_redirects')
      redirects.set(location.filePath, { ...location, target, destination: path })
    if (kind !== 'asset' && url.hash) fragments.push({ ...location, target, destination: path })
  }

  for (const [source, line] of site.staticRoutes) {
    inspect('redirect', source, new URL(site.origin), { filePath: '_redirects', line })
  }
  let pageCount = 0
  for (const page of site.pages.values()) {
    if (page.ignored) continue
    pageCount++
    for (const duplicate of page.duplicateIds) {
      issues.push({
        filePath: page.filePath,
        line: duplicate.line,
        code: 'duplicate-id',
        severity: 'warning',
        message: 'Use a unique id so fragments identify a single element.',
        target: duplicate.value
      })
    }
    for (const { kind, value, line } of page.references) {
      inspect(kind, value, page.url, { filePath: page.filePath, line })
    }
  }

  checkRedirects(redirects, issues)
  for (const fragment of fragments) {
    const { filePath, line, target } = fragment
    let path = fragment.destination
    const seen = new Set<string>()
    while (!seen.has(path)) {
      const redirect = redirects.get(path)
      if (!redirect) break
      seen.add(path)
      path = redirect.destination
    }
    const destination = site.pages.get(path)
    if (!destination || destination.ignored || seen.has(path)) continue
    if (!hasFragment(destination.anchors, target.slice(target.indexOf('#')))) {
      issues.push({
        filePath,
        line,
        target,
        code: 'missing-fragment',
        severity: 'error',
        message: 'No matching id or named anchor on the destination page.'
      })
    }
  }
  if (external.size) {
    const failures = await checkExternalLinks([...external.keys()])

    for (const [url, sources] of external) {
      const reason = failures.get(url)
      if (!reason) continue
      for (const source of sources) {
        issues.push({ ...source, code: 'external-link', severity: 'warning', message: reason })
      }
    }
  }

  issues.sort(
    (first, second) => first.filePath.localeCompare(second.filePath) || (first.line ?? 0) - (second.line ?? 0)
  )

  return {
    pageCount,
    issues,
    externalChecked: external.size,
    suggestedBase: options.base === undefined ? suggestBuildBase(site, issues) : undefined
  }
}
