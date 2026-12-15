import { readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'

import type { RuleCategory } from '@santi020k/eslint-plugin-astro-doctor'
import { runEnvironment, runRepositories, runRuntime, runSiteAudit, runSourceAnalysis } from './analysis/commands.js'
import {
  createPersistentBaseline,
  filterIntroducedDiagnostics,
  filterPersistentBaselineDiagnostics,
  prunePersistentBaseline,
  readPersistentBaseline,
  scanBaseline,
  writePersistentBaseline
} from './baseline.js'
import { loadConfig } from './config.js'
import {
  DEFAULT_BASELINE_FILE_NAME,
  DISABLED_THRESHOLD_SCORE,
  MAXIMUM_THRESHOLD_SCORE,
  MINIMUM_THRESHOLD_SCORE
} from './constants.js'
import { explainConfig, formatConfigExplanation } from './explain-config.js'
import { getDiffAstroFiles, getStagedAstroFiles, resolveBaseRevision } from './git.js'
import { runInit } from './init.js'
import { runInstall } from './install.js'
import { runLsp } from './lsp.js'
import type { WorkspacePackage } from './multi-project.js'
import {
  aggregateResults,
  autoDiscoverAstroProjects,
  resolveProjectDirectories,
  resolveProjectScope,
  scanProjects
} from './multi-project.js'
import type { PresetName } from './presets.js'
import { getPresetFailOn, getPresetRules, getPresetThreshold, isPresetName } from './presets.js'
import { formatConsoleReport, formatProjectScoreTable, formatScoreOnly } from './report/console.js'
import { formatGithubReport } from './report/github.js'
import { formatJsonReport, serializeJsonReport } from './report/json.js'
import { formatSarifReport, serializeSarifReport } from './report/sarif.js'
import { runRulesExplain } from './rules-explain.js'
import { scan } from './scanner/index.js'
import { isProjectAuditRelevantPath } from './scanner/project-audit.js'
import { trackRun } from './telemetry.js'
import type { AstroDoctorConfig, ProjectScanResult, ScanOptions, ScanResult } from './types.js'
import { createPresetReporter } from './utils/create-preset-reporter.js'
import { getPackageVersion } from './utils/get-package-version.js'
import { isFileInDirectory } from './utils/is-file-in-directory.js'
import { parseRuleCategory } from './utils/parse-rule-category.js'
import { runWhy } from './why.js'

type OutputFormat = 'console' | 'github' | 'sarif'

type ScanScope = 'full' | 'files' | 'changed'

interface CliOptions {
  readonly directory: string
  readonly help: boolean
  readonly version: boolean
  readonly json: string | boolean
  readonly jsonCompact: boolean
  readonly noScore: boolean
  readonly scoreOnly: boolean
  readonly quiet: boolean
  readonly verbose: boolean
  readonly preset?: PresetName
  readonly failOn: 'error' | 'warning' | 'off'
  readonly failOnProvided: boolean
  readonly format: OutputFormat
  readonly threshold: number
  readonly thresholdProvided: boolean
  readonly requireFiles: boolean
  readonly changedFilesFrom?: string
  readonly staged: boolean
  readonly diff: string | boolean
  readonly scope: ScanScope
  readonly base?: string
  readonly categories: readonly RuleCategory[]
  readonly fix: boolean
  readonly fixDryRun: boolean
  readonly noLint: boolean
  readonly noRespectInlineDisables: boolean
  readonly projects: readonly string[]
  readonly noTelemetry: boolean
  readonly baseline?: string
  readonly cache: boolean
}

const BOOLEAN_OPTIONS = new Set([
  '--fix',
  '--fix-dry-run',
  '--help',
  '-h',
  '--json-compact',
  '--no-lint',
  '--no-respect-inline-disables',
  '--no-score',
  '--no-telemetry',
  '--quiet',
  '--require-files',
  '--score',
  '--staged',
  '--verbose',
  '--version',
  '-v',
  '--cache'
])

const VALUE_OPTIONS = new Set([
  '--base',
  '--baseline',
  '--blocking',
  '--category',
  '--changed-files-from',
  '--dir',
  '-d',
  '--fail-on',
  '--format',
  '--preset',
  '--project',
  '--scope',
  '--threshold'
])

const OPTIONAL_VALUE_OPTIONS = new Set(['--diff', '--json'])

const validateBooleanArgument = (argument: string, optionName: string): boolean => {
  if (!BOOLEAN_OPTIONS.has(optionName)) return false

  if (argument.includes('=')) {
    throw new Error(`Option "${optionName}" does not accept a value.`)
  }

  return true
}

const validateValueArgument = (
  argv: readonly string[],
  argumentIndex: number,
  argument: string,
  optionName: string
): number | undefined => {
  if (!VALUE_OPTIONS.has(optionName)) return undefined

  if (argument.includes('=')) {
    if (argument.slice(argument.indexOf('=') + 1).length === 0) {
      throw new Error(`Option "${optionName}" requires a value.`)
    }

    return argumentIndex
  }

  const optionValue = argv[argumentIndex + 1]

  if (optionValue === undefined || optionValue.startsWith('-')) {
    throw new Error(`Option "${optionName}" requires a value.`)
  }

  return argumentIndex + 1
}

const validateOptionalValueArgument = (
  argv: readonly string[],
  argumentIndex: number,
  argument: string,
  optionName: string
): number | undefined => {
  if (!OPTIONAL_VALUE_OPTIONS.has(optionName)) return undefined

  const optionValue = argv[argumentIndex + 1]

  return !argument.includes('=') && optionValue !== undefined && !optionValue.startsWith('-')
    ? argumentIndex + 1
    : argumentIndex
}

const validateArguments = (argv: readonly string[]): void => {
  for (let argumentIndex = 0; argumentIndex < argv.length; argumentIndex++) {
    const argument = argv[argumentIndex]

    if (argument === undefined) continue

    const optionName = argument.split('=', 1)[0] ?? argument

    if (validateBooleanArgument(argument, optionName)) continue

    const validatedValueIndex = validateValueArgument(argv, argumentIndex, argument, optionName)

    if (validatedValueIndex !== undefined) {
      argumentIndex = validatedValueIndex

      continue
    }

    const validatedOptionalIndex = validateOptionalValueArgument(argv, argumentIndex, argument, optionName)

    if (validatedOptionalIndex !== undefined) {
      argumentIndex = validatedOptionalIndex

      continue
    }

    throw new Error(`Unknown option "${argument}". Run astro-doctor --help for usage.`)
  }
}

const validateSimpleArguments = (
  argv: readonly string[],
  booleanOptions: ReadonlySet<string>,
  valueOptions: ReadonlySet<string>
): void => {
  for (let argumentIndex = 0; argumentIndex < argv.length; argumentIndex++) {
    const argument = argv[argumentIndex]

    if (argument === undefined) continue

    const optionName = argument.split('=', 1)[0] ?? argument

    if (booleanOptions.has(optionName)) {
      if (argument.includes('=')) {
        throw new Error(`Option "${optionName}" does not accept a value.`)
      }

      continue
    }

    if (!valueOptions.has(optionName)) {
      throw new Error(`Unknown option "${argument}".`)
    }

    const validatedIndex = validateValueArgument(argv, argumentIndex, argument, optionName)

    if (validatedIndex === undefined) {
      throw new Error(`Option "${optionName}" requires a value.`)
    }

    argumentIndex = validatedIndex
  }
}

const getOptionValue = (argv: readonly string[], optionName: string, alias?: string): string | undefined => {
  const inlinePrefix = `${optionName}=`
  const inlineArgument = argv.find(argument => argument.startsWith(inlinePrefix))

  if (inlineArgument) return inlineArgument.slice(inlinePrefix.length)

  const optionIndex = argv.findIndex(argument => argument === optionName || (alias !== undefined && argument === alias))

  if (optionIndex === -1) return undefined

  const optionValue = argv[optionIndex + 1]

  return optionValue?.startsWith('-') ? undefined : optionValue
}

const getAllOptionValues = (argv: readonly string[], optionName: string): string[] => {
  const values: string[] = []

  for (const [i, arg] of argv.entries()) {
    const inlinePrefix = `${optionName}=`

    if (arg.startsWith(inlinePrefix)) {
      values.push(arg.slice(inlinePrefix.length))
    } else {
      const nextArg = argv[i + 1]

      if (arg === optionName && nextArg !== undefined && !nextArg.startsWith('-')) {
        values.push(nextArg)
      }
    }
  }

  return values
}

const getJsonOption = (argv: readonly string[]): CliOptions['json'] => {
  const jsonValue = getOptionValue(argv, '--json')

  if (jsonValue !== undefined) return jsonValue

  if (argv.includes('--json')) return true

  return false
}

const getDiffOption = (argv: readonly string[]): CliOptions['diff'] => {
  const diffValue = getOptionValue(argv, '--diff')

  if (diffValue === 'false') return false

  if (diffValue !== undefined) return diffValue

  if (argv.includes('--diff')) return true

  return false
}

const parseScope = (argv: readonly string[]): ScanScope => {
  const scope = getOptionValue(argv, '--scope')

  if (scope === undefined) {
    const hasPartialFileSelection =
      getDiffOption(argv) !== false ||
      argv.includes('--staged') ||
      getOptionValue(argv, '--changed-files-from') !== undefined

    return hasPartialFileSelection ? 'files' : 'full'
  }

  if (scope === 'full' || scope === 'files' || scope === 'changed') return scope

  throw new Error(`Unknown scope "${scope}". Valid values: full, files, changed.`)
}

const readChangedFiles = (filePath: string): string[] =>
  readFileSync(filePath, 'utf8')
    .split(/\r?\n/u)
    .map(changedFilePath => changedFilePath.trim())
    .filter(Boolean)

const parseCategories = (argv: readonly string[]): RuleCategory[] =>
  getAllOptionValues(argv, '--category').map(parseRuleCategory)

const parsePreset = (argv: readonly string[]): PresetName | undefined => {
  const presetValue = getOptionValue(argv, '--preset')

  if (presetValue === undefined) return undefined

  if (isPresetName(presetValue)) return presetValue

  throw new Error(`Unknown preset "${presetValue}". Valid values: recommended, strict, ci, all.`)
}

const getProjectsOption = (argv: readonly string[]): string[] => {
  const raw = getOptionValue(argv, '--project')

  if (!raw) return []

  // Support both comma-separated and repeated flags
  const fromComma = raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)

  const fromRepeat = getAllOptionValues(argv, '--project').flatMap(v =>
    v
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
  )

  return [...new Set([...fromComma, ...fromRepeat])]
}

const parseFailOn = (argv: readonly string[]): CliOptions['failOn'] => {
  const value = getOptionValue(argv, '--fail-on') ?? getOptionValue(argv, '--blocking')

  if (value === undefined || value === 'error') return 'error'

  if (value === 'warning' || value === 'off') return value

  throw new Error(`Unknown fail-on level "${value}". Valid values: error, warning, off.`)
}

const parseFormat = (argv: readonly string[]): OutputFormat => {
  const value = getOptionValue(argv, '--format')

  if (value === undefined || value === 'console') return 'console'

  if (value === 'github' || value === 'sarif') return value

  throw new Error(`Unknown format "${value}". Valid values: console, github, sarif.`)
}

const parseThreshold = (argv: readonly string[]): number => {
  const value = getOptionValue(argv, '--threshold')

  if (value === undefined) return DISABLED_THRESHOLD_SCORE

  if (!/^\d+$/u.test(value)) {
    throw new Error(`Invalid threshold "${value}". Expected an integer from 0 to 100.`)
  }

  const parsed = Number.parseInt(value, 10)

  if (parsed < MINIMUM_THRESHOLD_SCORE || parsed > MAXIMUM_THRESHOLD_SCORE) {
    throw new Error(`Invalid threshold "${value}". Expected an integer from 0 to 100.`)
  }

  return parsed
}

const validateFixPreviewArguments = (argv: string[]): void => {
  if (!argv.includes('--fix-dry-run')) return

  if (parseScope(argv) === 'changed') {
    throw new Error('--fix-dry-run cannot be combined with --scope changed; preview edits require full or files scope.')
  }

  if (argv.includes('--fix') || argv.includes('--no-lint')) {
    throw new Error('--fix-dry-run cannot be combined with --fix or --no-lint.')
  }

  if (argv.includes('--category') || argv.some(argument => argument.startsWith('--category='))) {
    throw new Error('--fix-dry-run requires an unfiltered scan; --category cannot be combined with fix previews.')
  }

  if (argv.includes('--score') || parseFormat(argv) !== 'console') {
    throw new Error(
      '--fix-dry-run requires console or JSON output; --score and other formats cannot be combined with fix previews.'
    )
  }
}

const parseArguments = (argv: string[]): CliOptions => {
  validateArguments(argv)

  validateFixPreviewArguments(argv)

  const directoryArg = getOptionValue(argv, '--dir', '-d')
  const directory = directoryArg ? resolve(directoryArg) : process.cwd()
  const failOnValue = getOptionValue(argv, '--fail-on') ?? getOptionValue(argv, '--blocking')
  const thresholdValue = getOptionValue(argv, '--threshold')

  return {
    directory,
    help: argv.includes('--help') || argv.includes('-h'),
    version: argv.includes('--version') || argv.includes('-v'),
    json: getJsonOption(argv),
    jsonCompact: argv.includes('--json-compact'),
    noScore: argv.includes('--no-score'),
    scoreOnly: argv.includes('--score'),
    quiet: argv.includes('--quiet'),
    verbose: argv.includes('--verbose'),
    preset: parsePreset(argv),
    failOn: parseFailOn(argv),
    failOnProvided: failOnValue !== undefined,
    format: parseFormat(argv),
    threshold: parseThreshold(argv),
    thresholdProvided: thresholdValue !== undefined,
    requireFiles: argv.includes('--require-files'),
    changedFilesFrom: getOptionValue(argv, '--changed-files-from'),
    staged: argv.includes('--staged'),
    diff: getDiffOption(argv),
    scope: parseScope(argv),
    base: getOptionValue(argv, '--base'),
    categories: parseCategories(argv),
    fix: argv.includes('--fix'),
    fixDryRun: argv.includes('--fix-dry-run'),
    noLint: argv.includes('--no-lint'),
    noRespectInlineDisables: argv.includes('--no-respect-inline-disables'),
    projects: getProjectsOption(argv),
    noTelemetry: argv.includes('--no-telemetry') || process.env.ASTRO_DOCTOR_NO_TELEMETRY === '1',
    baseline: getOptionValue(argv, '--baseline'),
    cache: argv.includes('--cache')
  }
}

const printHelp = (): void => {
  console.log(`
Astro Doctor — Your agent writes bad Astro. This catches it.

Usage:
  astro-doctor [command] [options]

Commands:
  (no command)             Scan the current directory
  audit                    Check built links, SEO, and island budgets together
  repos                    Review Astro apps and CI settings across Git repositories
  islands                  Inspect built pages, hydration strategies, and JavaScript budgets
  links                    Check built links, anchors, assets and redirects
  seo                      Audit metadata, sitemaps and robots.txt in the build
  runtime <url>            Measure a running page in Chromium and optionally save a trace
  dead-code                Find potentially unused components, layouts, and assets
  duplicates               Locate repeated Astro template sections
  env                      Check installed Node.js, Astro, and integration compatibility
  init                     Create starter config, ESLint config, and GitHub Action
  install                  Set up GitHub Actions, agent skills, and hooks
  why <file>:<line>        Explain the issue at a specific file location
  rules [list]             List rules, filter by --category or show active rules with --preset
  rules explain <rule-id>  Explain an Astro Doctor or upstream Astro rule
                           Both rules commands accept --preset <name> and --json
  baseline create          Save current findings as a persistent baseline
  baseline update          Replace an existing persistent baseline
  baseline prune           Remove resolved findings without accepting new ones
  explain-config <file>    Show preset, matching overrides, ignores, and rule severities
  experimental-lsp         Start the experimental language server (--stdio)

Scan options:
  -d, --dir <path>                  Directory to scan (default: cwd)
      --project <name|path>         Scan a specific workspace project by package name or relative
                                    path (repeat or comma-separate for multiple projects)
      --diff [base]                 Scan files changed vs. a base branch (default: main/master)
      --scope <scope>               full | files | changed (introduced diagnostics only)
      --base <ref>                  Base revision for files or changed scope
      --staged                      Scan only git-staged Astro Doctor files (pre-commit)
      --changed-files-from <path>   Scan newline-separated changed files from a file
      --category <cat>              Filter to one category (repeat for multiple)
                                    Categories: performance | accessibility | security | best-practices
      --preset <name>               recommended (default) | strict | ci | all
      --fix                         Apply safe automatic fixes
      --fix-dry-run                 Preview fixes without writes (full/files scope)
      --cache                       Cache lint results by file content
      --baseline <path>             Suppress findings stored in a persistent baseline
      --no-lint                     Skip lint; report a clean result
      --no-respect-inline-disables  Audit mode: ignore eslint-disable comments

Output options:
      --score                       Print only the numeric health score (0–100)
      --no-score                    Omit the health score from the report
      --verbose                     Show per-rule summary alongside findings
      --json [path]                 Output a JSON report (stdout or a file)
      --json-compact                Compact single-line JSON (use with --json)
      --format <fmt>                console (default) | github | sarif
      --quiet                       Show errors only; suppress warnings from output

Exit / threshold options:
      --fail-on <level>             Exit 1 on severity: error | warning | off (default: error)
      --blocking <level>            Alias for --fail-on
      --threshold <score>           Exit 1 when health score is below this (0–100)
      --require-files               Exit 1 when a full scan finds no .astro files

Other:
      --no-telemetry                Opt out of anonymous usage telemetry
                                    (also: ASTRO_DOCTOR_NO_TELEMETRY=1)
  -v, --version                     Print the installed version
  -h, --help                        Show this help message

Install options:
  init [--preset recommended|strict|ci|all]

  install [-y] [--dry-run] [--agent-hooks]
    -y, --yes      Skip all prompts
    --dry-run      Preview what would be installed without writing files
    --agent-hooks  Install native Claude Code and Cursor hooks

Configuration:
  Add a doctor.config.ts (or .js, .mjs, .cjs, .json, .jsonc) to your project root.
  Supports: preset, rules, overrides, ignore, projects, failOn, threshold

Optional analyses (use --help on any command for details):
  astro-doctor islands --max-eager 2 --max-js-kb 150
  astro-doctor audit --max-eager 2 --format github
  astro-doctor repos --dir .. --json
  astro-doctor links --site https://example.org --json
  astro-doctor seo --fail-on warning
  astro-doctor runtime http://localhost:4321 --trace trace.json
  astro-doctor dead-code --dir apps/site --json
  astro-doctor duplicates --ignore "examples/**"

Rule discovery:
  astro-doctor rules list --preset recommended --json
  astro-doctor rules list --category performance
  astro-doctor rules explain no-astro-component-hydration
  astro-doctor rules explain astro/jsx-a11y/alt-text --preset all
  `)
}

const handleJsonOutput = (
  scanResult: ScanResult,
  options: CliOptions,
  projects?: readonly ProjectScanResult[]
): void => {
  const report = formatJsonReport(scanResult, options.directory, projects, options.scope)
  const reportJson = serializeJsonReport(report, options.jsonCompact)

  if (typeof options.json === 'string') {
    writeFileSync(options.json, reportJson, 'utf8')

    console.log(`JSON report written to ${options.json}`)

    return
  }

  console.log(reportJson)
}

const checkRequiredFiles = (result: ScanResult, options: CliOptions): boolean => {
  if (!options.requireFiles || result.astroFileCount !== 0) return true

  const message =
    'No .astro files found. Check the checkout, selected projects and ignore patterns, or remove --require-files.'

  if (options.format === 'github' && options.json === false) console.log(`::error title=require-files::${message}`)
  else console.error(message)

  process.exitCode = 1

  return false
}

const printReport = (scanResult: ScanResult, options: CliOptions, projects?: readonly ProjectScanResult[]): boolean => {
  const missingFiles = isFullFileSelection(options) && !checkRequiredFiles(scanResult, options)

  if (options.scoreOnly) {
    if (!missingFiles) console.log(formatScoreOnly(scanResult))

    return true
  }

  if (options.json !== false) {
    handleJsonOutput(scanResult, options, projects)
  } else if (options.format === 'github') {
    const githubOutput = formatGithubReport(scanResult)

    if (githubOutput) console.log(githubOutput)
  } else if (options.format === 'sarif') {
    console.log(serializeSarifReport(formatSarifReport(scanResult, options.directory), options.jsonCompact))
  } else {
    const displayResult = options.quiet
      ? { ...scanResult, diagnostics: scanResult.diagnostics.filter(d => d.severity === 'error') }
      : scanResult

    if (missingFiles && displayResult.diagnostics.length === 0) return true

    const showScore = !missingFiles && !options.noScore
    const report = formatConsoleReport(displayResult, options.directory, showScore, options.verbose)

    console.log(report)

    if (projects && projects.length > 0) {
      console.log(formatProjectScoreTable(projects, scanResult, showScore))
    }
  }

  return false
}

const checkThresholds = (scanResult: ScanResult, effectiveFailOn: string, effectiveThreshold: number): void => {
  const shouldFailOnSeverity =
    (effectiveFailOn === 'error' && scanResult.errorCount > 0) ||
    (effectiveFailOn === 'warning' && (scanResult.errorCount > 0 || scanResult.warningCount > 0))

  const shouldFailOnThreshold = effectiveThreshold !== -1 && scanResult.score < effectiveThreshold

  if (shouldFailOnSeverity || shouldFailOnThreshold) {
    if (shouldFailOnThreshold && !shouldFailOnSeverity) {
      console.error(`\nScore ${scanResult.score}/100 is below threshold of ${effectiveThreshold}. Failing.`)
    }

    process.exitCode = 1
  }
}

const getEffectivePreset = (options: CliOptions, config: AstroDoctorConfig | null): PresetName =>
  options.preset ?? config?.preset ?? 'recommended'

const getEffectiveFailOn = (
  options: CliOptions,
  config: AstroDoctorConfig | null,
  preset: PresetName
): CliOptions['failOn'] => (options.failOnProvided ? options.failOn : (config?.failOn ?? getPresetFailOn(preset)))

const getEffectiveThreshold = (options: CliOptions, config: AstroDoctorConfig | null, preset: PresetName): number =>
  options.thresholdProvided ? options.threshold : (config?.threshold ?? getPresetThreshold(preset))

const getEffectiveRules = (
  config: AstroDoctorConfig | null,
  preset: PresetName | undefined
): NonNullable<AstroDoctorConfig['rules']> => ({
  ...getPresetRules(preset ?? 'recommended'),
  ...config?.rules
})

const isScanRelevantPath = (filePath: string): boolean =>
  filePath.endsWith('.astro') || isProjectAuditRelevantPath(filePath)
const getBaseOption = (options: CliOptions): string | undefined =>
  options.base ?? (typeof options.diff === 'string' ? options.diff : undefined)

const resolveFilesToScan = (options: CliOptions): string[] | undefined => {
  if (options.staged) {
    const files = getStagedAstroFiles(options.directory)

    if (files.length === 0 && shouldPrintProgress(options)) {
      console.log('No staged Astro Doctor files found — nothing to scan.\n')
    }

    return files
  }

  if (options.changedFilesFrom) {
    return [...new Set(readChangedFiles(options.changedFilesFrom).map(file => resolve(options.directory, file)))]
  }

  if (options.scope !== 'full' || options.diff !== false) {
    const files = getDiffAstroFiles(options.directory, getBaseOption(options))

    if (files.length === 0 && shouldPrintProgress(options)) {
      console.log('No changed Astro Doctor files found in diff — nothing to scan.\n')
    }

    return files
  }

  return undefined
}

const resolveEffectiveProjects = (options: CliOptions, config: AstroDoctorConfig | null): string[] => {
  if (options.projects.length > 0) return [...options.projects]

  return config?.projects && config.projects.length > 0 ? [...config.projects] : []
}

const tryResolveFilesToScan = (options: CliOptions): { files: string[] | undefined; failed: boolean } => {
  try {
    return { files: resolveFilesToScan(options), failed: false }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)

    console.error(`\nFailed to resolve files: ${message}`)

    process.exitCode = 1

    return { files: undefined, failed: true }
  }
}

const hasOnlyIrrelevantChangedFiles = (files: string[] | undefined): boolean =>
  files !== undefined && files.length > 0 && !files.some(isScanRelevantPath)

const shouldPrintProgress = (options: CliOptions): boolean =>
  options.json !== true && options.format === 'console' && !options.scoreOnly

const shouldSkipIrrelevantFiles = (options: CliOptions, files: string[] | undefined): boolean => {
  if (!hasOnlyIrrelevantChangedFiles(files) || options.json !== false || !shouldPrintProgress(options)) return false

  console.log('No Astro Doctor files found in the changed files list — nothing to scan.\n')

  return true
}

const tryScan = async (scanOptions: ScanOptions): Promise<ScanResult | null> => {
  try {
    return await scan(scanOptions)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)

    console.error(`\nFailed to scan: ${message}`)

    process.exitCode = 1

    return null
  }
}

const isFullFileSelection = (options: CliOptions): boolean =>
  options.scope === 'full' && options.diff === false && !options.staged && options.changedFilesFrom === undefined

const isFullBaselineComparison = (options: CliOptions): boolean =>
  isFullFileSelection(options) && options.categories.length === 0 && !options.noLint && options.projects.length === 0

const applyPersistentBaseline = (result: ScanResult, options: CliOptions): ScanResult => {
  if (options.baseline === undefined) return result

  const baselinePath = isAbsolute(options.baseline) ? options.baseline : resolve(options.directory, options.baseline)

  const baseline = readPersistentBaseline(baselinePath)

  return filterPersistentBaselineDiagnostics(result, baseline, options.directory, isFullBaselineComparison(options))
}

const reportOperationFailure = (operation: string, error: unknown): void => {
  const message = error instanceof Error ? error.message : String(error)

  console.error(`\nFailed to ${operation}: ${message}`)

  process.exitCode = 1
}

const tryApplyPersistentBaseline = (result: ScanResult, options: CliOptions): ScanResult | null => {
  try {
    return applyPersistentBaseline(result, options)
  } catch (error) {
    reportOperationFailure('apply persistent baseline', error)

    return null
  }
}

const filterIntroducedProjectResults = (
  options: CliOptions,
  config: AstroDoctorConfig | null,
  projectResults: readonly ProjectScanResult[],
  filesToScan: readonly string[],
  baseScanOptions: BaseScanOptions
): Promise<ProjectScanResult[]> => {
  const baseRevision = resolveBaseRevision(options.directory, getBaseOption(options))

  return Array.fromAsync(projectResults, async projectResult => {
    const { config: mergedConfig, files } = await resolveProjectScope(
      projectResult,
      projectResults,
      options.directory,
      config,
      filesToScan
    )

    if (!files?.length) return projectResult

    const baseline = await scanBaseline({
      repositoryDirectory: options.directory,
      projectDirectory: projectResult.directory,
      files,
      baseRevision,
      scanOptions: {
        ...baseScanOptions,
        ignore: mergedConfig.ignore,
        rules: getEffectiveRules(mergedConfig, options.preset ?? mergedConfig.preset),
        overrides: mergedConfig.overrides
      }
    })

    const introducedResult = filterIntroducedDiagnostics(
      projectResult,
      baseline.result,
      projectResult.directory,
      baseline.rootDirectory
    )

    return {
      ...introducedResult,
      name: projectResult.name,
      directory: projectResult.directory
    }
  })
}

const tryScanProjects = async (options: Parameters<typeof scanProjects>[0]): Promise<ProjectScanResult[] | null> => {
  try {
    return await scanProjects(options)
  } catch (error) {
    reportOperationFailure('scan projects', error)

    return null
  }
}

const tryFilterIntroducedProjectResults = async (
  options: CliOptions,
  config: AstroDoctorConfig,
  projectResults: readonly ProjectScanResult[],
  filesToScan: readonly string[],
  baseScanOptions: BaseScanOptions
): Promise<ProjectScanResult[] | null> => {
  try {
    return await filterIntroducedProjectResults(options, config, projectResults, filesToScan, baseScanOptions)
  } catch (error) {
    reportOperationFailure('compare baseline', error)

    return null
  }
}

const applyProjectBaseline = (projectResults: ProjectScanResult[], options: CliOptions): ScanResult | null => {
  if (options.baseline === undefined) return aggregateResults(projectResults)

  try {
    const baselineProgress = applyPersistentBaseline(aggregateResults(projectResults), options).baselineProgress

    const filteredProjects = projectResults.map(projectResult => ({
      ...applyPersistentBaseline(projectResult, options),
      name: projectResult.name,
      directory: projectResult.directory
    }))

    projectResults.splice(0, projectResults.length, ...filteredProjects)

    return { ...aggregateResults(projectResults), baselineProgress }
  } catch (error) {
    reportOperationFailure('apply persistent baseline', error)

    return null
  }
}

const executeMultiProjectScan = async (
  options: CliOptions,
  config: AstroDoctorConfig | null,
  effectiveProjects: string[],
  effectivePreset: PresetName,
  effectiveFailOn: string,
  effectiveThreshold: number,
  baseScanOptions: BaseScanOptions
): Promise<void> => {
  const { files: filesToScan, failed } = tryResolveFilesToScan(options)

  const effectiveConfig: AstroDoctorConfig = {
    ...config,
    preset: effectivePreset
  }

  if (failed) return

  if (shouldPrintProgress(options)) {
    console.log(`\nScanning ${effectiveProjects.length} project(s) in ${options.directory}...\n`)
  }

  let projectResults = await tryScanProjects({
    rootDirectory: options.directory,
    projectArgs: effectiveProjects,
    rootConfig: effectiveConfig,
    preset: options.preset,
    onPreset: createPresetReporter(options, console.warn),
    scanOptions: {
      ...baseScanOptions,
      files: filesToScan
    }
  })

  if (!projectResults) return

  if (options.scope === 'changed' && filesToScan?.length) {
    projectResults = await tryFilterIntroducedProjectResults(
      options,
      effectiveConfig,
      projectResults,
      filesToScan,
      baseScanOptions
    )

    if (!projectResults) return
  }

  const aggregate = applyProjectBaseline(projectResults, options)

  if (aggregate === null) return

  if (printReport(aggregate, options, projectResults)) return

  checkThresholds(aggregate, effectiveFailOn, effectiveThreshold)
}

interface BaseScanOptions {
  categories: readonly RuleCategory[] | undefined
  fix: boolean
  fixDryRun?: boolean
  failOnParseError?: boolean
  noLint: boolean
  noRespectInlineDisables: boolean
  cache: boolean
}

const resolveProjectsWithDiscovery = async (
  options: CliOptions,
  config: AstroDoctorConfig | null
): Promise<string[]> => {
  const explicit = resolveEffectiveProjects(options, config)

  if (explicit.length > 0) return explicit

  const discovered = await autoDiscoverAstroProjects(options.directory)

  return discovered.length > 0 ? discovered.map(pkg => pkg.directory) : []
}

const tryFilterIntroducedScanResult = async (
  options: CliOptions,
  config: AstroDoctorConfig | null,
  effectivePreset: PresetName | undefined,
  baseScanOptions: BaseScanOptions,
  filesToScan: readonly string[],
  scanResult: ScanResult
): Promise<ScanResult | null> => {
  try {
    const baseRevision = resolveBaseRevision(options.directory, getBaseOption(options))

    const baseline = await scanBaseline({
      repositoryDirectory: options.directory,
      projectDirectory: options.directory,
      files: filesToScan,
      baseRevision,
      scanOptions: {
        ...baseScanOptions,
        ignore: config?.ignore,
        rules: getEffectiveRules(config, effectivePreset),
        overrides: config?.overrides
      }
    })

    return filterIntroducedDiagnostics(scanResult, baseline.result, options.directory, baseline.rootDirectory)
  } catch (error) {
    reportOperationFailure('compare baseline', error)

    return null
  }
}

const resolveReportedScanResult = async (
  options: CliOptions,
  config: AstroDoctorConfig | null,
  effectivePreset: PresetName | undefined,
  baseScanOptions: BaseScanOptions,
  filesToScan: readonly string[] | undefined,
  scanResult: ScanResult
): Promise<ScanResult | null> => {
  const introducedResult =
    options.scope === 'changed' && filesToScan?.length
      ? await tryFilterIntroducedScanResult(options, config, effectivePreset, baseScanOptions, filesToScan, scanResult)
      : scanResult

  return introducedResult === null ? null : tryApplyPersistentBaseline(introducedResult, options)
}

const executeSingleDirectoryScan = async (
  options: CliOptions,
  config: AstroDoctorConfig | null,
  effectivePreset: PresetName,
  effectiveFailOn: string,
  effectiveThreshold: number,
  baseScanOptions: BaseScanOptions
): Promise<void> => {
  const { files: filesToScan, failed } = tryResolveFilesToScan(options)

  if (failed) return

  if (shouldSkipIrrelevantFiles(options, filesToScan)) return

  const scanOptions = {
    ...baseScanOptions,
    directory: options.directory,
    files: filesToScan,
    ignore: config?.ignore,
    rules: getEffectiveRules(config, effectivePreset),
    overrides: config?.overrides
  }

  if (shouldPrintProgress(options)) {
    console.log(`\nScanning ${options.directory}...\n`)
  }

  const scanResult = await tryScan(scanOptions)

  if (!scanResult) return
  if (scanResult.astroFileCount) createPresetReporter(options, console.warn)(effectivePreset)

  const effectiveScanResult = await resolveReportedScanResult(
    options,
    config,
    effectivePreset,
    baseScanOptions,
    filesToScan,
    scanResult
  )

  if (!effectiveScanResult) return

  if (printReport(effectiveScanResult, options)) return

  checkThresholds(effectiveScanResult, effectiveFailOn, effectiveThreshold)
}

const executeScan = async (options: CliOptions): Promise<void> => {
  const config = await loadConfig(options.directory)

  const reportingOptions = {
    ...options,
    projects: options.projects.length > 0 ? options.projects : (config?.projects ?? [])
  }

  const effectivePreset = getEffectivePreset(options, config)
  const effectiveFailOn = getEffectiveFailOn(options, config, effectivePreset)
  const effectiveThreshold = getEffectiveThreshold(options, config, effectivePreset)

  const baseScanOptions: BaseScanOptions = {
    categories: options.categories.length > 0 ? options.categories : undefined,
    fix: options.fix,
    fixDryRun: options.fixDryRun,
    failOnParseError: true,
    noLint: options.noLint,
    noRespectInlineDisables: options.noRespectInlineDisables,
    cache: options.cache
  }

  // ── Multi-project mode ──────────────────────────────────────────────────────
  const effectiveProjects = await resolveProjectsWithDiscovery(options, config)

  if (effectiveProjects.length > 0) {
    await executeMultiProjectScan(
      reportingOptions,
      config,
      effectiveProjects,
      effectivePreset,
      effectiveFailOn,
      effectiveThreshold,
      baseScanOptions
    )

    return
  }

  // ── Single-directory mode ───────────────────────────────────────────────────
  await executeSingleDirectoryScan(
    reportingOptions,
    config,
    effectivePreset,
    effectiveFailOn,
    effectiveThreshold,
    baseScanOptions
  )
}

const removeValueOption = (argv: readonly string[], optionName: string): string[] => {
  const remainingArguments: string[] = []

  for (let argumentIndex = 0; argumentIndex < argv.length; argumentIndex++) {
    const argument = argv[argumentIndex]

    if (argument === optionName) {
      argumentIndex++

      continue
    }

    if (argument?.startsWith(`${optionName}=`)) continue

    if (argument !== undefined) remainingArguments.push(argument)
  }

  return remainingArguments
}

const createBaselineResult = async (options: CliOptions): Promise<ScanResult | null> => {
  const config = await loadConfig(options.directory)
  const effectivePreset = getEffectivePreset(options, config)
  const effectiveProjects = await resolveProjectsWithDiscovery(options, config)
  const reportPreset = createPresetReporter(options, console.warn)

  const scanOptions: BaseScanOptions = {
    categories: options.categories.length > 0 ? options.categories : undefined,
    fix: false,
    failOnParseError: true,
    noLint: options.noLint,
    noRespectInlineDisables: options.noRespectInlineDisables,
    cache: options.cache
  }

  if (effectiveProjects.length > 0) {
    const projectResults = await tryScanProjects({
      rootDirectory: options.directory,
      projectArgs: effectiveProjects,
      rootConfig: {
        ...config,
        preset: effectivePreset
      },
      preset: options.preset,
      onPreset: reportPreset,
      scanOptions
    })

    return projectResults ? aggregateResults(projectResults) : null
  }

  const result = await tryScan({
    ...scanOptions,
    directory: options.directory,
    ignore: config?.ignore,
    overrides: config?.overrides,
    rules: getEffectiveRules(config, effectivePreset)
  })
  if (result?.astroFileCount) reportPreset(effectivePreset)
  return result
}

const validatePruneOptions = async (options: CliOptions): Promise<void> => {
  const config = await loadConfig(options.directory)

  if (!isFullBaselineComparison(options) || options.fix || options.fixDryRun || (config?.projects?.length ?? 0) > 0) {
    throw new Error('Baseline pruning requires a full scan without file, category, project, fix, or no-lint filters.')
  }
}

const readBaselineForPruning = (action: string | undefined, outputPath: string) =>
  action === 'prune' ? readPersistentBaseline(outputPath) : undefined

const runBaselineCommand = async (argv: string[]): Promise<void> => {
  const action = argv[0]

  if (!new Set(['create', 'update', 'prune']).has(action ?? '')) {
    throw new Error('Usage: astro-doctor baseline create|update|prune [--output <path>] [scan options]')
  }

  const outputValue = getOptionValue(argv, '--output')

  if (argv.includes('--output') && outputValue === undefined) {
    throw new Error('Option "--output" requires a value.')
  }

  const scanArguments = removeValueOption(argv.slice(1), '--output')
  const options = parseArguments(scanArguments)

  if (action === 'prune') await validatePruneOptions(options)

  const outputPath = resolve(options.directory, outputValue ?? DEFAULT_BASELINE_FILE_NAME)
  const previousBaseline = readBaselineForPruning(action, outputPath)
  const result = await createBaselineResult(options)

  if (!result || !checkRequiredFiles(result, options)) return

  const baseline =
    previousBaseline === undefined
      ? createPersistentBaseline(result, options.directory)
      : prunePersistentBaseline(result, previousBaseline, options.directory)

  writePersistentBaseline(outputPath, baseline)

  const findingCount = baseline.entries.reduce((total, entry) => total + entry.count, 0)

  console.log(`Baseline written to ${outputPath} with ${findingCount} finding${findingCount === 1 ? '' : 's'}.`)
}

const handleInit = (argv: string[], noTelemetry: boolean) => {
  try {
    validateSimpleArguments(argv.slice(1), new Set(), new Set(['--preset']))

    trackRun({ command: 'init', flags: {} }, noTelemetry)

    runInit(argv.slice(1))
  } catch (error) {
    reportOperationFailure('parse init arguments', error)
  }
}

const handleInstall = async (argv: string[], noTelemetry: boolean) => {
  try {
    validateSimpleArguments(argv.slice(1), new Set(['-y', '--yes', '--dry-run', '--agent-hooks']), new Set())

    trackRun({ command: 'install', flags: { dryRun: argv.includes('--dry-run') } }, noTelemetry)

    await runInstall(argv.slice(1))
  } catch (error) {
    reportOperationFailure('parse install arguments', error)
  }
}

const handleWhy = async (argv: string[], noTelemetry: boolean) => {
  const location = argv[1]

  if (!location) {
    console.error('\nUsage: astro-doctor why <file>:<line>\nExample: astro-doctor why src/pages/index.astro:42\n')

    process.exitCode = 1

    return
  }

  trackRun({ command: 'why', flags: {} }, noTelemetry)

  await runWhy(location)
}

const handleRules = (argv: string[], noTelemetry: boolean) => {
  trackRun({ command: 'rules', flags: {} }, noTelemetry)

  runRulesExplain(argv.slice(1))
}

const handleLsp = (argv: string[], noTelemetry: boolean) => {
  try {
    validateSimpleArguments(argv.slice(1), new Set(['--stdio']), new Set())

    trackRun({ command: 'lsp', flags: {} }, noTelemetry)

    runLsp()
  } catch (error) {
    reportOperationFailure('parse LSP arguments', error)
  }
}

const handleBaseline = async (argv: string[], noTelemetry: boolean) => {
  trackRun({ command: 'baseline', flags: {} }, noTelemetry)

  try {
    await runBaselineCommand(argv.slice(1))
  } catch (error) {
    reportOperationFailure('manage baseline', error)
  }
}

const selectExplanationProject = (
  filePath: string,
  projects: readonly WorkspacePackage[],
  hasProjectSelection: boolean
): WorkspacePackage | undefined => {
  const project = projects
    .filter(candidate => isFileInDirectory(filePath, candidate.directory))
    .sort((firstProject, secondProject) => secondProject.directory.length - firstProject.directory.length)[0]

  if (project === undefined && hasProjectSelection) {
    throw new Error('The file is outside the selected projects and is excluded from the workspace scan.')
  }

  return project
}

const handleExplainConfig = async (argv: string[]): Promise<void> => {
  try {
    const filePath = argv[1]

    if (filePath === undefined || filePath.startsWith('-')) {
      throw new Error('Usage: astro-doctor explain-config <file> [--dir <path>] [--preset <preset>] [--json]')
    }

    const argumentsForOptions = argv.slice(2)

    validateSimpleArguments(argumentsForOptions, new Set(['--json']), new Set(['--dir', '-d', '--preset']))

    const options = parseArguments(argumentsForOptions)
    const rootConfig = await loadConfig(options.directory)
    const preset = getEffectivePreset(options, rootConfig)
    const effectiveConfig = { ...rootConfig, preset }
    const projectArgs = await resolveProjectsWithDiscovery(options, rootConfig)
    const projects = await resolveProjectDirectories(projectArgs, options.directory)
    const absolutePath = resolve(options.directory, filePath)
    const project = selectExplanationProject(absolutePath, projects, projectArgs.length > 0)
    const directory = project?.directory ?? options.directory
    const config =
      project === undefined
        ? effectiveConfig
        : (await resolveProjectScope(project, projects, options.directory, effectiveConfig)).config
    const selectedPreset = options.preset ?? config.preset ?? preset

    const explanation = await explainConfig(
      absolutePath,
      directory,
      {
        ...config,
        rules: getEffectiveRules(config, selectedPreset)
      },
      selectedPreset
    )

    console.log(options.json === false ? formatConfigExplanation(explanation) : JSON.stringify(explanation, null, 2))
  } catch (error) {
    reportOperationFailure('explain configuration', error)
  }
}

const handleAnalysis =
  (analyze: (argv: string[]) => Promise<string>) =>
  async (argv: string[]): Promise<void> => {
    console.log(await analyze(argv))
  }

const commandRunners: Record<string, (argv: string[], noTelemetry: boolean) => Promise<void> | void> = {
  audit: handleAnalysis(runSiteAudit),
  repos: handleAnalysis(runRepositories),
  islands: handleAnalysis(runSiteAudit),
  links: handleAnalysis(runSiteAudit),
  seo: handleAnalysis(runSiteAudit),
  runtime: handleAnalysis(runRuntime),
  'dead-code': handleAnalysis(runSourceAnalysis),
  duplicates: handleAnalysis(runSourceAnalysis),
  env: handleAnalysis(runEnvironment),
  init: handleInit,
  install: handleInstall,
  why: handleWhy,
  rules: handleRules,
  'experimental-lsp': handleLsp,
  baseline: handleBaseline,
  'explain-config': handleExplainConfig
}

const executeCommand = async (argv: string[]): Promise<void> => {
  const subcommand = argv[0]
  const noTelemetry = argv.includes('--no-telemetry') || process.env.ASTRO_DOCTOR_NO_TELEMETRY === '1'
  const runner = subcommand ? commandRunners[subcommand] : undefined

  if (runner) {
    await runner(argv, noTelemetry)

    return
  }

  let options: CliOptions

  try {
    options = parseArguments(argv)
  } catch (error) {
    reportOperationFailure('parse arguments', error)

    return
  }

  if (options.version) {
    console.log(getPackageVersion())

    return
  }

  if (options.help) {
    printHelp()

    return
  }

  await executeScan(options)

  trackRun(
    {
      command: 'scan',
      flags: {
        staged: options.staged,
        requireFiles: options.requireFiles,
        diff: options.diff !== false,
        project: options.projects.length > 0,
        preset: options.preset !== undefined,
        noLint: options.noLint,
        verbose: options.verbose,
        quiet: options.quiet,
        json: options.json !== false,
        categories: options.categories.length > 0
      }
    },
    options.noTelemetry
  )
}

export const runCli = async (argv: string[] = process.argv.slice(2)): Promise<void> => {
  try {
    await executeCommand(argv)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
