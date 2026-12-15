import { getBudgetIssues } from '../utils/get-budget-issues.js'
import { openBuild } from '../utils/open-build.js'
import { formatSiteReport, indexBuiltSite, type SiteReport } from './built-site.js'
import { createIslandsAudit, type IslandsOptions, type IslandsReport } from './islands.js'
import { auditLinks } from './links.js'
import { auditSeo, type SeoOptions } from './seo.js'

interface AuditOptions extends IslandsOptions, SeoOptions {
  readonly external?: boolean
}

interface AuditReport extends SiteReport {
  readonly islands: IslandsReport
}

export const analyzeBuild = async (directory: string, options: AuditOptions): Promise<AuditReport> => {
  const build = await openBuild(directory, options, true)
  const hydration = await createIslandsAudit(build, options)
  const site = indexBuiltSite(build, 'audit', hydration.inspect)
  const seo = auditSeo(site, options)
  const links = await auditLinks(site, options)
  const islands = hydration.report()
  return {
    ...links,
    externalSkipped: seo.externalSkipped,
    issues: [...links.issues, ...seo.issues, ...getBudgetIssues(islands)],
    islands
  }
}

export const formatAudit = (report: AuditReport): string => {
  const { islandCount, pages } = report.islands
  const eager = pages.reduce((sum, page) => sum + page.eagerCount, 0)
  const largest = pages[0]
  const peak = largest ? ` · largest local JS payload ${largest.jsBytes} bytes in ${largest.filePath}` : ''
  return `${islandCount} islands · ${eager} eager${peak}\n${formatSiteReport(report)}`
}
