import { relative, resolve } from 'node:path'

import type { SiteIssue } from '../analysis/built-site.js'
import { DEFAULT_DIAGNOSTIC_COLUMN_NUMBER, DEFAULT_DIAGNOSTIC_LINE_NUMBER } from '../constants.js'
import { formatAnnotation } from '../report/github.js'

export const formatAnalysisAnnotations = (issues: readonly SiteIssue[], directory?: string): string =>
  issues
    .map(issue =>
      formatAnnotation({
        severity: issue.severity,
        filePath: directory
          ? relative(process.cwd(), resolve(directory, issue.filePath)).replaceAll('\\', '/')
          : issue.filePath,
        ruleId: issue.code,
        line: issue.line ?? DEFAULT_DIAGNOSTIC_LINE_NUMBER,
        column: issue.column ?? DEFAULT_DIAGNOSTIC_COLUMN_NUMBER,
        message: issue.target ? `${issue.message}  ${issue.target}` : issue.message
      })
    )
    .join('\n')
