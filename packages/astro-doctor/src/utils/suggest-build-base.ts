import type { BuiltSite, SiteIssue } from '../analysis/built-site.js'
import { MINIMUM_BASE_MATCH_RATIO, MINIMUM_BASE_MATCH_TARGETS } from '../constants.js'
import { getBuildPath } from './get-build-path.js'

export const suggestBuildBase = (site: BuiltSite, issues: readonly SiteIssue[]): string | undefined => {
  const paths = new Set<string>()
  for (const issue of issues) {
    if (!issue.target || !['missing-asset', 'broken-link', 'broken-redirect', 'unverified-route'].includes(issue.code))
      continue
    const [path] = issue.target.split('#')
    if (path) paths.add(path)
  }
  if (paths.size < MINIMUM_BASE_MATCH_TARGETS) return undefined
  const scores = new Map<string, number>()
  for (const path of paths) {
    const url = URL.parse(path, site.origin)
    if (!url || url.origin !== site.origin) continue
    for (const match of path.matchAll(/\//gu)) {
      if (!match.index) continue
      const base = path.slice(0, match.index + 1)
      if (!/^\/(?:[\w.-]+\/)+$/u.test(base) || !getBuildPath(url, base, site.files)) continue
      scores.set(base, (scores.get(base) ?? 0) + 1)
    }
  }
  const best = [...scores].sort((first, second) => second[1] - first[1])[0]
  return best && best[1] >= MINIMUM_BASE_MATCH_TARGETS && best[1] / paths.size >= MINIMUM_BASE_MATCH_RATIO
    ? best[0]
    : undefined
}
