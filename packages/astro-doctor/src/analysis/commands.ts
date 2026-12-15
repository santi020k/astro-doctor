import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { type ParseArgsOptionsConfig, parseArgs } from 'node:util'

import { DEFAULT_OBSERVATION_MS } from '../constants.js'
import { formatAnalysisAnnotations } from '../utils/format-analysis-annotations.js'
import type { SiteIssue } from './built-site.js'

const common = {
  help: { type: 'boolean', short: 'h' },
  json: { type: 'boolean' },
  format: { type: 'string' },
  'no-telemetry': { type: 'boolean' }
} satisfies ParseArgsOptionsConfig

const local = { ...common, dir: { type: 'string', short: 'd' } } satisfies ParseArgsOptionsConfig

const build = { ...local, 'out-dir': { type: 'string' }, base: { type: 'string' } } satisfies ParseArgsOptionsConfig

const readDirectory = (input: string | undefined): string => {
  const directory = resolve(input ?? process.cwd())

  if (input === '' || !statSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('Provide an existing project directory with --dir.')
  }

  return directory
}

const readLimit = (flag: string, value: string | undefined): number | undefined => {
  if (value === undefined) return undefined

  const limit = Number(value)

  if (!/^\d+$/u.test(value) || !Number.isSafeInteger(limit))
    throw new Error(`--${flag} requires a non-negative integer.`)

  return limit
}

const outputFlags = '[--json | --format github]'

const getFormat = (values: { format?: string; json?: boolean }) => {
  if (values.format && values.json) throw new Error('Choose --json or --format, not both.')
  const format = values.format ?? 'console'
  if (format !== 'github' && format !== 'console') throw new Error('Use --format github or console.')
  return values.json ? 'json' : format
}

const enforceGate = (gate: string, issues: readonly SiteIssue[]) => {
  if (gate !== 'off' && issues.some(issue => gate === 'warning' || issue.severity === 'error')) process.exitCode = 1
}

export const runSiteAudit = async (argv: string[]): Promise<string> => {
  const command = argv[0]
  const links = command === 'links' || command === 'audit'
  const seo = command === 'seo' || command === 'audit'
  const budgets = command === 'islands' || command === 'audit'
  const { values } = parseArgs({
    args: argv.slice(1),
    options: {
      ...build,
      site: { type: 'string' },
      'fail-on': { type: 'string', default: 'error' },
      exclude: { type: 'string', multiple: true },
      external: { type: 'boolean' },
      'max-eager': { type: 'string' },
      'max-js-kb': { type: 'string' },
      'sitemap-origin': { type: 'string', multiple: true },
      'require-sitemap-coverage': { type: 'boolean' },
      'require-json-ld': { type: 'boolean' }
    }
  })
  if (values.help) {
    const flags = [
      `astro-doctor ${command} [--dir <project>] [--out-dir <dist>] [--base /path/] [--site <url>]`,
      '[--exclude <glob>]... [--fail-on error|warning|off]',
      outputFlags
    ]
    if (budgets) flags.push('[--max-eager <count>] [--max-js-kb <kB>]')
    if (seo) flags.push('[--sitemap-origin <origin>]... [--require-sitemap-coverage] [--require-json-ld]')
    if (links)
      flags.push(
        '[--external]\nChecks built pages offline by default. --external sends public HTTP(S) requests including query strings.'
      )
    return flags.join(' ')
  }

  const format = getFormat(values)
  if (!links && values.external) throw new Error('--external is only available for links or audit.')
  if (!seo && (values['sitemap-origin'] || values['require-sitemap-coverage'] || values['require-json-ld']))
    throw new Error('Use sitemap and JSON-LD options with seo or audit.')
  if (!budgets && (values['max-eager'] !== undefined || values['max-js-kb'] !== undefined))
    throw new Error('Use budgets with islands or audit.')
  const gate = values['fail-on']
  if (gate !== 'error' && gate !== 'warning' && gate !== 'off') throw new Error('Use --fail-on error, warning, or off.')
  if (values['out-dir'] === '') throw new Error('Provide a build directory with --out-dir.')
  if (values.exclude?.includes('')) throw new Error('Provide a non-empty --exclude glob.')

  const directory = readDirectory(values.dir)
  const options = {
    base: values.base,
    outDir: values['out-dir'],
    site: values.site,
    external: values.external,
    exclude: values.exclude,
    maxEager: readLimit('max-eager', values['max-eager']),
    maxJsKb: readLimit('max-js-kb', values['max-js-kb']),
    sitemapOrigins: values['sitemap-origin'],
    requireSitemapCoverage: values['require-sitemap-coverage'],
    requireJsonLd: values['require-json-ld']
  }
  const render = async (issues: readonly SiteIssue[], data: unknown, consoleOutput: () => string) => {
    enforceGate(gate, issues)
    if (format === 'json') return JSON.stringify(data)
    if (format === 'github') {
      const { getBuildSettings } = await import('../utils/get-build-settings.js')
      return formatAnalysisAnnotations(issues, getBuildSettings(directory, options).output)
    }
    return consoleOutput()
  }
  if (command === 'islands') {
    const { analyzeIslands, formatIslands } = await import('./islands.js')
    const { getBudgetIssues } = await import('../utils/get-budget-issues.js')
    const report = await analyzeIslands(directory, options)
    return render(getBudgetIssues(report), report, () => formatIslands(report))
  }
  if (command === 'audit') {
    const { analyzeBuild, formatAudit } = await import('./audit.js')
    const report = await analyzeBuild(directory, options)
    return render(report.issues, report, () => formatAudit(report))
  }
  const { formatSiteReport } = await import('./built-site.js')
  const report = links
    ? await (await import('./links.js')).analyzeLinks(directory, options)
    : await (await import('./seo.js')).analyzeSeo(directory, options)
  return render(report.issues, report, () => formatSiteReport(report))
}

export const runRuntime = async (argv: string[]): Promise<string> => {
  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    options: {
      ...common,
      'wait-ms': { type: 'string' },
      trace: { type: 'string' }
    }
  })

  const [url] = positionals
  const usage = `astro-doctor runtime <url> [--wait-ms <ms>] [--trace <file>] ${outputFlags}`

  if (values.help) {
    return `${usage}\nOpens the URL in Chromium and observes the page for ${DEFAULT_OBSERVATION_MS} ms after load by default. Traces may contain private page data.`
  }

  if (!url || positionals.length !== 1) throw new Error(usage)
  if (values.trace === '') throw new Error('Provide a new trace file path with --trace.')

  const format = getFormat(values)
  const waitMs = readLimit('wait-ms', values['wait-ms'])
  const { analyzeRuntime, formatRuntime } = await import('./runtime.js')
  const report = await analyzeRuntime(url, { waitMs, trace: values.trace })

  if (format === 'github')
    return formatAnalysisAnnotations(
      report.issues.map(message => ({
        code: 'runtime',
        filePath: report.url,
        severity: 'warning',
        message
      }))
    )
  return format === 'json' ? JSON.stringify(report) : formatRuntime(report)
}

const skipped = (files: readonly string[]): SiteIssue[] =>
  files.map(filePath => ({
    code: 'skipped-file',
    filePath,
    severity: 'warning',
    message: 'Could not inspect this file. Results may be incomplete.'
  }))

export const runSourceAnalysis = async (argv: string[]): Promise<string> => {
  const { values } = parseArgs({
    args: argv.slice(1),
    options: { ...local, ignore: { type: 'string', multiple: true } }
  })

  if (values.help) {
    return `astro-doctor ${argv[0]} [--dir <project>] [--ignore <glob>]... ${outputFlags}`
  }

  const directory = readDirectory(values.dir)

  const format = getFormat(values)
  if (argv[0] === 'duplicates') {
    const { analyzeDuplicates, formatDuplicates } = await import('./duplicates.js')
    const report = await analyzeDuplicates(directory, values.ignore)

    if (format === 'github') {
      const issues = report.groups.flatMap(group =>
        group.occurrences.map(
          (location): SiteIssue => ({
            ...location,
            severity: 'warning',
            code: 'duplicate-template',
            message: `${group.elementCount} elements repeated in ${group.occurrences.length} locations. Consider extracting a shared component.`
          })
        )
      )
      return formatAnalysisAnnotations([...issues, ...skipped(report.skippedFiles)], directory)
    }
    return format === 'json' ? JSON.stringify(report) : formatDuplicates(report)
  }

  const { analyzeDeadCode, formatDeadCode } = await import('./dead-code.js')
  const report = await analyzeDeadCode(directory, values.ignore)

  if (format === 'github')
    return formatAnalysisAnnotations(
      [
        ...report.unused.map(
          (file): SiteIssue => ({
            filePath: file.filePath,
            severity: 'warning',
            code: `unused-${file.kind}`,
            message: `Potentially unused ${file.kind}. Check for dynamic references before removal.`
          })
        ),
        ...report.dynamicFiles.map(
          (filePath): SiteIssue => ({
            filePath,
            severity: 'warning',
            code: 'dynamic-reference',
            message: 'Dynamic paths may hide references.'
          })
        ),
        ...skipped(report.skippedFiles)
      ],
      directory
    )
  return format === 'json' ? JSON.stringify(report) : formatDeadCode(report)
}

export const runRepositories = async (argv: string[]): Promise<string> => {
  const { values } = parseArgs({
    args: argv.slice(1),
    options: {
      ...local,
      scan: { type: 'boolean' },
      'include-libraries': { type: 'boolean' },
      'fail-on': { type: 'string', default: 'error' }
    }
  })
  if (values.help)
    return [
      `astro-doctor repos [--dir <parent>] [--scan [--include-libraries]] [--fail-on error|warning|off] ${outputFlags}`,
      'Inspect local Git repositories without running their scripts.',
      '--scan groups recommended app diagnostics and marks literal Doctor config exceptions.',
      '--include-libraries also checks component templates without requiring a site build.'
    ].join('\n')
  if (values['include-libraries'] && !values.scan) throw new Error('--include-libraries requires --scan.')
  const directory = readDirectory(values.dir)
  const format = getFormat(values)
  const gate = values['fail-on']
  if (gate !== 'error' && gate !== 'warning' && gate !== 'off') throw new Error('Use --fail-on error, warning, or off.')
  const { analyzeRepositories, formatRepositories } = await import('./repositories.js')
  const report = await analyzeRepositories(directory, values.scan, values['include-libraries'])
  enforceGate(gate, report.issues)
  if (format === 'github') return formatAnalysisAnnotations(report.issues, directory)
  return format === 'json' ? JSON.stringify(report) : formatRepositories(report)
}

export const runEnvironment = async (argv: string[]): Promise<string> => {
  const { values } = parseArgs({ args: argv.slice(1), options: local })
  if (values.help) return `Usage: astro-doctor env [--dir <path>] ${outputFlags}`
  const directory = readDirectory(values.dir)
  const format = getFormat(values)
  const { inspectEnvironment, formatEnvironment } = await import('../environment.js')
  const report = await inspectEnvironment(directory)
  const failures = report.projects.flatMap(project =>
    project.checks
      .filter(check => check.status === 'fail')
      .map(
        (check): SiteIssue => ({
          code: `env-${check.kind}`,
          severity: 'error',
          filePath: `${project.directory}/package.json`,
          message: check.message
        })
      )
  )
  if (failures.length) process.exitCode = 1
  if (format === 'github') return formatAnalysisAnnotations(failures, directory)
  return format === 'json' ? JSON.stringify(report) : formatEnvironment(report)
}
