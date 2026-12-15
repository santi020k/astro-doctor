import type { SiteIssue } from '../analysis/built-site.js'
import type { IslandsReport } from '../analysis/islands.js'

export const getBudgetIssues = (report: IslandsReport): SiteIssue[] =>
  report.pages.flatMap(page =>
    page.violations.map(
      (message): SiteIssue => ({
        code: 'island-budget',
        filePath: page.filePath,
        severity: 'error',
        message
      })
    )
  )
