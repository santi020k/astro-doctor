import { isAbsolute, relative, sep } from 'node:path'

import type { Diagnostic, JsonReport } from '../packages/astro-doctor/src/types.js'
import {
  PR_COMMENT_MAX_FINDING_CHARACTERS,
  PR_COMMENT_MAX_ISSUES,
  PR_COMMENT_SHORT_SHA_LENGTH,
  PR_COMMENT_VISIBLE_ISSUES
} from './constants.ts'

interface CommentContext {
  readonly workspace: string
  readonly repositoryUrl: string
  readonly headSha: string
  readonly runId: string
  readonly diffOnly: boolean
  readonly minimumScore: number
}

export const COMMENT_MARKER = '<!-- astro-doctor-comment -->'
const RULES_URL = 'https://doctor.santi020k.com/docs/rules'

const countLabel = (count: number, label: string): string => `${count} ${label}${count === 1 ? '' : 's'}`

const escapeText = (value: string): string =>
  value.replaceAll(/[\r\n]+/gu, ' ').replaceAll(/[&<>|`*_~@#[\]\\]/gu, character => `&#${character.charCodeAt(0)};`)

const formatLocation = (issue: Diagnostic, context: CommentContext): string => {
  const path = isAbsolute(issue.filePath) ? relative(context.workspace, issue.filePath) : issue.filePath
  const segments = path.split(sep)
  const label = escapeText(`${segments.join('/')}:${issue.line}:${issue.column}`)

  if (segments.includes('..') || isAbsolute(path)) return label

  const encodedPath = segments
    .map(segment => encodeURIComponent(segment).replaceAll('(', '%28').replaceAll(')', '%29'))
    .join('/')

  return `[${label}](${context.repositoryUrl}/blob/${context.headSha}/${encodedPath}#L${issue.line})`
}

const formatFinding = (issue: Diagnostic, context: CommentContext): string => {
  const severity = issue.severity === 'error' ? 'Error' : 'Warning'
  const rule = issue.ruleId.replace(/^astro-doctor\//u, '')
  const ruleLink =
    /^astro-doctor\/[a-z0-9-]+$/u.test(issue.ruleId) && rule !== 'parse-error'
      ? `[\`${rule}\`](${RULES_URL}/${rule})`
      : escapeText(rule)
  const location = formatLocation(issue, context)
  const header = `**${severity}** &nbsp; ${ruleLink} · ${location}`
  const finding = `${header}<br>${escapeText(issue.message)}`

  if (finding.length <= PR_COMMENT_MAX_FINDING_CHARACTERS) return finding

  const title = header.length <= PR_COMMENT_MAX_FINDING_CHARACTERS ? header : `**${severity}**`

  return `${title}<br>See the workflow run for the full message.`
}

const formatFindings = (report: JsonReport, context: CommentContext): string => {
  if (report.diagnostics.length === 0) {
    if (report.astroFileCount === 0 || report.fileCount === 0) return '**No Astro templates scanned.**'

    return context.diffOnly ? '**No new issues found.**' : '**No issues found.**'
  }

  const findings = report.diagnostics
    .toSorted((first, second) => Number(second.severity === 'error') - Number(first.severity === 'error'))
    .slice(0, PR_COMMENT_MAX_ISSUES)
    .map(issue => formatFinding(issue, context))
  const remaining = findings.slice(PR_COMMENT_VISIBLE_ISSUES)
  const sections = findings.slice(0, PR_COMMENT_VISIBLE_ISSUES)

  if (remaining.length > 0) {
    sections.push(
      `<details>\n<summary>Show ${remaining.length} more ${remaining.length === 1 ? 'issue' : 'issues'}</summary>\n\n${remaining.join('\n\n')}\n\n</details>`
    )
  }

  if (report.diagnostics.length > findings.length) {
    sections.push(
      `Showing ${findings.length} of ${report.diagnostics.length} issues. Run \`pnpm dlx @santi020k/astro-doctor@latest\` locally for the full report.`
    )
  }

  return sections.join('\n\n')
}

export const formatPrComment = (report: JsonReport, context: CommentContext): string => {
  const { score, scoreLabel, fileCount, errorCount, warningCount, scoreBreakdown } = report
  const summary = [
    `**${countLabel(errorCount, 'error')}**`,
    `**${countLabel(warningCount, 'warning')}**`,
    `${countLabel(fileCount, 'file')} scanned`,
    context.diffOnly ? 'New issues only' : 'Full scan'
  ].join(' &nbsp;·&nbsp; ')
  const heading = fileCount === 0 ? '## Astro Doctor' : `## Astro Doctor &nbsp; \`${score}/100 · ${scoreLabel}\``
  const sections = [`${COMMENT_MARKER}\n${heading}`, summary]

  if (score < context.minimumScore) {
    sections.push(`> **Below minimum score** · This check requires ${context.minimumScore}/100.`)
  }

  sections.push(formatFindings(report, context))

  if (scoreBreakdown && errorCount + warningCount > 0) {
    sections.push(
      [
        '<details>',
        '<summary>Category scores</summary>',
        '',
        '| Category | Score |',
        '| --- | ---: |',
        `| Performance | ${scoreBreakdown.performance} |`,
        `| Accessibility | ${scoreBreakdown.accessibility} |`,
        `| Security | ${scoreBreakdown.security} |`,
        `| Best practices | ${scoreBreakdown['best-practices']} |`,
        '',
        '</details>'
      ].join('\n')
    )
  }

  const run = `[View workflow run](${context.repositoryUrl}/actions/runs/${context.runId})`
  const commit = `[\`${context.headSha.slice(0, PR_COMMENT_SHORT_SHA_LENGTH)}\`](${context.repositoryUrl}/commit/${context.headSha})`

  sections.push(`<sub>${run} · [Rule reference](${RULES_URL}) · ${commit}</sub>`)

  return sections.join('\n\n')
}
