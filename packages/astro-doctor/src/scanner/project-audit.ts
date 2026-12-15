import { existsSync, readFileSync } from 'node:fs'
import { extname, isAbsolute, relative, resolve } from 'node:path'

import { isPublicSecretEnv } from '@santi020k/eslint-plugin-astro-doctor'
import { escape as escapeGlob, globSync } from 'glob'
import { intersects, major, valid, validRange } from 'semver'
import typescript from 'typescript'

import {
  ASTRO_CONFIG_FILE_NAMES,
  DEFAULT_DIAGNOSTIC_COLUMN_NUMBER,
  DEFAULT_DIAGNOSTIC_LINE_NUMBER
} from '../constants.js'
import { getProjectRuleMeta } from '../project-rules.js'
import type { Diagnostic, ScanOptions, Severity } from '../types.js'
import { findPnpmWorkspaceDirectory } from '../utils/find-pnpm-workspace-directory.js'
import { getDeclaredAstroVersion } from '../utils/get-declared-astro-version.js'
import { getDocumentedEnvReads } from '../utils/get-documented-env-reads.js'
import { getRuleSeverity } from '../utils/get-rule-severity.js'
import { getServerRenderingFeature } from '../utils/get-server-rendering-feature.js'
import { getStaticConfigValue } from '../utils/get-static-config-value.js'
import { hasMarkdownOptions } from '../utils/has-markdown-options.js'
import { isFileInDirectory } from '../utils/is-file-in-directory.js'
import { maskCodeComments, maskCodeLiterals } from '../utils/mask-code-literals.js'
import { MISSING_PROPERTY, parseStaticConfig } from '../utils/parse-static-config.js'
import { type AstroConfigFile, readAstroConfig } from '../utils/read-astro-config.js'
import { readPackageManifest } from '../utils/read-package-manifest.js'

import { buildIgnorePatterns } from './file-discovery.js'

const CONTENT_CONFIG_FILE_NAMES = [
  'src/content.config.ts',
  'src/content.config.mts',
  'src/content.config.mjs',
  'src/content.config.js',
  'src/content/config.ts',
  'src/content/config.mts',
  'src/content/config.mjs',
  'src/content/config.js'
]

const APP_SOURCE_EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.jsx', '.tsx']
const ASTRO_FETCH_ENTRYPOINT_EXTENSIONS = ['.ts', '.js', '.mjs', '.mts']
const DEFAULT_ASTRO_SOURCE_DIRECTORY = 'src'
const DEFAULT_ASTRO_FETCH_FILE_NAME = 'fetch'
const SITEMAP_INTEGRATION = '@astrojs/sitemap'
const SERVER_ADAPTER_RULE = 'astro-doctor/require-server-adapter'
const INTEGRATIONS_WITHOUT_ADAPTERS = new Set([
  SITEMAP_INTEGRATION,
  '@astrojs/alpinejs',
  '@astrojs/markdoc',
  '@astrojs/mdx',
  '@astrojs/preact',
  '@astrojs/react',
  '@astrojs/solid-js',
  '@astrojs/svelte',
  '@astrojs/tailwind',
  '@astrojs/vue'
])

const ASTRO_FETCH_ENTRYPOINT_FILE_NAMES = ASTRO_FETCH_ENTRYPOINT_EXTENSIONS.map(
  extension => `${DEFAULT_ASTRO_SOURCE_DIRECTORY}/${DEFAULT_ASTRO_FETCH_FILE_NAME}${extension}`
)

const ASTRO_7_EXPERIMENTAL_FLAG_MIGRATIONS = [
  {
    propertyName: 'advancedRouting',
    message:
      'Remove experimental.advancedRouting. Advanced routing is stable in Astro 7 and uses src/fetch.* or the top-level fetchFile option.'
  },
  {
    propertyName: 'cache',
    message: 'Move experimental.cache to the top-level cache field for Astro 7.'
  },
  {
    propertyName: 'logger',
    message: 'Move experimental.logger to the top-level logger field for Astro 7.'
  },
  {
    propertyName: 'queuedRendering',
    message: 'Remove experimental.queuedRendering. Queued rendering is always enabled in Astro 7.'
  },
  {
    propertyName: 'routeRules',
    message: 'Move experimental.routeRules to the top-level routeRules field for Astro 7.'
  },
  {
    propertyName: 'rustCompiler',
    message: 'Remove experimental.rustCompiler. The Rust compiler is the only compiler in Astro 7.'
  }
]

const PACKAGE_FILE_NAME = 'package.json'

const COMPETING_LOCK_FILE_NAMES = ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'bun.lock', 'bun.lockb']

const ENV_EXAMPLE_FILE_NAME = '.env.example'
const CONTENT_DIRECTORY_NAME = 'src/content'
const ACTIONS_DIRECTORY_NAME = 'src/actions'
const ACTION_FILE_GLOB = 'src/actions/**/*.{js,mjs,cjs,ts,mts,cts}'
const ASTRO_FILE_GLOB = '**/*.astro'
const ASTRO_7_VERSION_RANGE = '>=7.0.0'

const PROJECT_AUDIT_FILE_NAMES = [
  ...ASTRO_CONFIG_FILE_NAMES,
  ...CONTENT_CONFIG_FILE_NAMES,
  ...ASTRO_FETCH_ENTRYPOINT_FILE_NAMES,
  PACKAGE_FILE_NAME,
  ...COMPETING_LOCK_FILE_NAMES,
  ENV_EXAMPLE_FILE_NAME
]

interface Location {
  readonly line: number
  readonly column: number
}

interface ObjectRange {
  readonly openingIndex: number
  readonly closingIndex: number
}

interface ProjectAuditOptions {
  readonly directory: string
  readonly files?: readonly string[]
  readonly rules?: ScanOptions['rules']
  readonly astroFiles?: readonly string[]
  readonly ignore?: readonly string[]
}

const toProjectPath = (rootDirectory: string, filePath: string): string =>
  (isAbsolute(filePath) ? relative(rootDirectory, filePath) : filePath).replaceAll('\\', '/')

export const isProjectAuditRelevantPath = (filePath: string): boolean => {
  const normalizedFilePath = filePath.replaceAll('\\', '/')

  return (
    APP_SOURCE_EXTENSIONS.some(extension => normalizedFilePath.endsWith(extension)) ||
    PROJECT_AUDIT_FILE_NAMES.some(
      projectPath => normalizedFilePath === projectPath || normalizedFilePath.endsWith(`/${projectPath}`)
    ) ||
    normalizedFilePath.startsWith(`${CONTENT_DIRECTORY_NAME}/`) ||
    normalizedFilePath.includes(`/${CONTENT_DIRECTORY_NAME}/`) ||
    normalizedFilePath.startsWith(`${ACTIONS_DIRECTORY_NAME}/`) ||
    normalizedFilePath.includes(`/${ACTIONS_DIRECTORY_NAME}/`)
  )
}

const toAbsolutePath = (rootDirectory: string, projectPath: string): string => resolve(rootDirectory, projectPath)

const getSelectedProjectPaths = (
  rootDirectory: string,
  filePaths: readonly string[] | undefined
): Set<string> | undefined =>
  filePaths === undefined ? undefined : new Set(filePaths.map(filePath => toProjectPath(rootDirectory, filePath)))

const isSelected = (selectedProjectPaths: Set<string> | undefined, projectPath: string): boolean =>
  selectedProjectPaths === undefined || selectedProjectPaths.has(projectPath)

const isAnySelected = (selectedProjectPaths: Set<string> | undefined, projectPaths: readonly string[]): boolean =>
  projectPaths.some(projectPath => isSelected(selectedProjectPaths, projectPath))

const isSelectedByPrefix = (selectedProjectPaths: Set<string> | undefined, projectPathPrefix: string): boolean =>
  selectedProjectPaths === undefined ||
  [...selectedProjectPaths].some(projectPath => projectPath.startsWith(projectPathPrefix))

const findExistingProjectFile = (rootDirectory: string, projectPaths: readonly string[]): string | undefined =>
  projectPaths.find(projectPath => existsSync(toAbsolutePath(rootDirectory, projectPath)))

const readProjectFile = (rootDirectory: string, projectPath: string): string | undefined => {
  const filePath = toAbsolutePath(rootDirectory, projectPath)

  return existsSync(filePath) ? readFileSync(filePath, 'utf8') : undefined
}

const supportsAstro7 = (version: string | undefined): boolean => {
  if (version === undefined) return false

  const exactVersion = valid(version)

  if (exactVersion !== null) return major(exactVersion) >= 7

  const versionRange = validRange(version)

  return versionRange !== null && intersects(versionRange, ASTRO_7_VERSION_RANGE)
}

const isAstro7Project = (rootDirectory: string): boolean => {
  const installedManifest = readPackageManifest(resolve(rootDirectory, 'node_modules/astro/package.json'))

  if (installedManifest?.version !== undefined) {
    return supportsAstro7(installedManifest.version)
  }

  const projectManifest = readPackageManifest(resolve(rootDirectory, PACKAGE_FILE_NAME))

  return supportsAstro7(getDeclaredAstroVersion(rootDirectory, projectManifest))
}

const getLocation = (content: string, searchText: string): Location =>
  getLocationAtIndex(content, content.indexOf(searchText))

const getLocationAtIndex = (content: string, matchIndex: number): Location => {
  if (matchIndex < 0) {
    return {
      line: DEFAULT_DIAGNOSTIC_LINE_NUMBER,
      column: DEFAULT_DIAGNOSTIC_COLUMN_NUMBER
    }
  }

  const contentBeforeMatch = content.slice(0, matchIndex)
  const lines = contentBeforeMatch.split(/\r?\n/u)
  const lastLine = lines.at(-1) ?? ''

  return {
    line: lines.length,
    column: lastLine.length + DEFAULT_DIAGNOSTIC_COLUMN_NUMBER
  }
}

const findObjectRange = (maskedContent: string, openingIndex: number): ObjectRange | undefined => {
  if (maskedContent[openingIndex] !== '{') return undefined

  let objectDepth = 0

  for (let characterIndex = openingIndex; characterIndex < maskedContent.length; characterIndex += 1) {
    const character = maskedContent[characterIndex]

    if (character === '{') objectDepth += 1

    if (character !== '}') continue

    objectDepth -= 1

    if (objectDepth === 0) {
      return {
        openingIndex,
        closingIndex: characterIndex
      }
    }
  }

  return undefined
}

const findNextNonWhitespaceIndex = (content: string, startIndex: number): number => {
  for (let characterIndex = startIndex; characterIndex < content.length; characterIndex += 1) {
    if (!/\s/u.test(content[characterIndex] ?? '')) return characterIndex
  }

  return -1
}

const findPreviousNonWhitespaceIndex = (content: string, startIndex: number): number => {
  for (let characterIndex = startIndex; characterIndex >= 0; characterIndex -= 1) {
    if (!/\s/u.test(content[characterIndex] ?? '')) return characterIndex
  }

  return -1
}

const findTopLevelPropertyIndex = (
  maskedContent: string,
  objectRange: ObjectRange,
  propertyName: string,
  sourceContent = maskedContent
): number | undefined => {
  const propertyPattern = new RegExp(
    `^(?:(?:${propertyName}|['"]${propertyName}['"])\\s*:|${propertyName}(?=\\s*[,}]))`,
    'u'
  )

  const propertySearchContent = maskCodeComments(sourceContent)
  let objectDepth = 1

  for (
    let characterIndex = objectRange.openingIndex + 1;
    characterIndex < objectRange.closingIndex;
    characterIndex += 1
  ) {
    const character = maskedContent[characterIndex]

    if (character === '{') {
      objectDepth += 1

      continue
    }

    if (character === '}') {
      objectDepth -= 1

      continue
    }

    if (objectDepth !== 1) continue

    const previousCharacterIndex = findPreviousNonWhitespaceIndex(maskedContent, characterIndex - 1)

    const previousCharacter = maskedContent[previousCharacterIndex] ?? ''

    if (
      (previousCharacter === '{' || previousCharacter === ',') &&
      propertyPattern.test(propertySearchContent.slice(characterIndex))
    ) {
      return characterIndex
    }
  }

  return undefined
}

const hasTopLevelProperty = (
  maskedContent: string,
  objectRange: ObjectRange,
  propertyName: string,
  sourceContent = maskedContent
): boolean => findTopLevelPropertyIndex(maskedContent, objectRange, propertyName, sourceContent) !== undefined

const getEffectiveSeverity = (ruleId: string, rules: ScanOptions['rules']): Severity | undefined => {
  const ruleOverride = getRuleSeverity(rules?.[ruleId])

  if (ruleOverride === 'off') return undefined

  if (ruleOverride === 'error') return 'error'

  if (ruleOverride === 'warn') return 'warning'

  const projectRuleMetadata = getProjectRuleMeta(ruleId)

  return projectRuleMetadata?.recommended ? projectRuleMetadata.severity : undefined
}

const createDiagnostic = (
  rootDirectory: string,
  rules: ScanOptions['rules'],
  ruleId: string,
  projectPath: string,
  message: string,
  location: Location = {
    line: DEFAULT_DIAGNOSTIC_LINE_NUMBER,
    column: DEFAULT_DIAGNOSTIC_COLUMN_NUMBER
  },
  messageId?: string
): Diagnostic | undefined => {
  const projectRuleMeta = getProjectRuleMeta(ruleId)
  const severity = getEffectiveSeverity(ruleId, rules)

  if (projectRuleMeta === undefined || severity === undefined) return undefined

  return {
    ruleId,
    severity,
    message,
    ...(messageId ? { messageId } : {}),
    filePath: toAbsolutePath(rootDirectory, projectPath),
    line: location.line,
    column: location.column,
    category: projectRuleMeta.category
  }
}

const pushDiagnostic = (diagnostics: Diagnostic[], diagnostic: Diagnostic | undefined): void => {
  if (diagnostic !== undefined) diagnostics.push(diagnostic)
}

const isPackageManagerAuditSelected = (selectedProjectPaths: Set<string> | undefined): boolean =>
  isSelected(selectedProjectPaths, PACKAGE_FILE_NAME) ||
  COMPETING_LOCK_FILE_NAMES.some(lockFileName => isSelected(selectedProjectPaths, lockFileName))

const getPackageManagerContent = (
  packageJsonContent: string,
  workspaceDirectory: string | undefined
): string | undefined => {
  if (packageJsonContent.includes('"packageManager"')) return packageJsonContent

  return workspaceDirectory === undefined ? undefined : readProjectFile(workspaceDirectory, PACKAGE_FILE_NAME)
}

const hasCompetingLockFile = (directories: ReadonlySet<string>): boolean =>
  [...directories].some(directory =>
    COMPETING_LOCK_FILE_NAMES.some(lockFileName => existsSync(toAbsolutePath(directory, lockFileName)))
  )

const auditPackageManager = (
  options: ProjectAuditOptions,
  selectedProjectPaths: Set<string> | undefined,
  diagnostics: Diagnostic[]
): void => {
  if (!isPackageManagerAuditSelected(selectedProjectPaths)) return

  const packageJsonContent = readProjectFile(options.directory, PACKAGE_FILE_NAME)

  if (packageJsonContent === undefined) return

  const workspaceDirectory = findPnpmWorkspaceDirectory(options.directory)

  const packageManagerContent = getPackageManagerContent(packageJsonContent, workspaceDirectory)

  const auditedDirectories = new Set([
    options.directory,
    ...(workspaceDirectory === undefined ? [] : [workspaceDirectory])
  ])

  const usesPnpm =
    packageManagerContent?.includes('"packageManager"') === true && packageManagerContent.includes('"pnpm@')

  if (usesPnpm && !hasCompetingLockFile(auditedDirectories)) return

  pushDiagnostic(
    diagnostics,
    createDiagnostic(
      options.directory,
      options.rules,
      'astro-doctor/prefer-pnpm',
      PACKAGE_FILE_NAME,
      'Use pnpm consistently: declare it in packageManager at the package or workspace root and remove competing npm, Yarn, or Bun lockfiles.',
      getLocation(packageJsonContent, '"packageManager"')
    )
  )
}

const auditAstroSecurityConfig = (
  options: ProjectAuditOptions,
  astroConfig: AstroConfigFile,
  diagnostics: Diagnostic[]
): void => {
  const { config, content, projectPath } = astroConfig

  if (!config) return

  const checkOrigin = config.property('security', 'checkOrigin')

  if (checkOrigin?.value?.kind === typescript.SyntaxKind.FalseKeyword) {
    pushDiagnostic(
      diagnostics,
      createDiagnostic(
        options.directory,
        options.rules,
        'astro-doctor/no-disabled-origin-check',
        projectPath,
        'Do not disable Astro security.checkOrigin unless you have a specific CSRF mitigation in place.',
        getLocationAtIndex(content, checkOrigin.index)
      )
    )
  }

  const allowedDomains = config.property('security', 'allowedDomains')

  if (
    allowedDomains?.value &&
    typescript.isArrayLiteralExpression(allowedDomains.value) &&
    allowedDomains.value.elements.some(
      element => typescript.isObjectLiteralExpression(element) && element.properties.length === 0
    )
  ) {
    pushDiagnostic(
      diagnostics,
      createDiagnostic(
        options.directory,
        options.rules,
        'astro-doctor/no-open-allowed-domains',
        projectPath,
        'Avoid security.allowedDomains: [{}]. Configure explicit trusted host patterns instead.',
        getLocationAtIndex(content, allowedDomains.index)
      )
    )
  }

  for (const propertyName of ['secure', 'httpOnly', 'sameSite']) {
    const property = config.property('session', 'cookie', propertyName)

    if (property?.value?.kind !== typescript.SyntaxKind.FalseKeyword) continue

    pushDiagnostic(
      diagnostics,
      createDiagnostic(
        options.directory,
        options.rules,
        'astro-doctor/no-insecure-session-cookie',
        projectPath,
        `Do not set session.cookie.${propertyName} to false. Keep Astro's secure session cookie defaults.`,
        getLocationAtIndex(content, property.index)
      )
    )
  }
}

const auditSitemapSite = (
  options: ProjectAuditOptions,
  astroConfig: AstroConfigFile,
  diagnostics: Diagnostic[]
): void => {
  const { config, content, projectPath } = astroConfig
  const sitemap = config?.integrations?.find(integration => integration.moduleName === SITEMAP_INTEGRATION)

  if (!config || !sitemap) return

  const site = config.property('site')

  if (site !== MISSING_PROPERTY) {
    const value = site?.value

    if (!value) return

    if (typescript.isStringLiteralLike(value)) {
      if (/^https?:\/\/[^/\s]/iu.test(value.text) && URL.canParse(value.text)) return
    } else if (
      value.kind !== typescript.SyntaxKind.NullKeyword &&
      value.kind !== typescript.SyntaxKind.FalseKeyword &&
      value.kind !== typescript.SyntaxKind.TrueKeyword &&
      !typescript.isNumericLiteral(value)
    ) {
      return
    }
  }

  pushDiagnostic(
    diagnostics,
    createDiagnostic(
      options.directory,
      options.rules,
      'astro-doctor/require-sitemap-site',
      projectPath,
      'Set site to your deployed HTTP or HTTPS URL so @astrojs/sitemap can generate absolute page URLs.',
      getLocationAtIndex(content, site?.index ?? sitemap.index)
    )
  )
}

const auditAstro7Config = (
  options: ProjectAuditOptions,
  astroConfig: AstroConfigFile,
  diagnostics: Diagnostic[]
): void => {
  const { config, content, projectPath } = astroConfig

  if (!config) return

  for (const migration of ASTRO_7_EXPERIMENTAL_FLAG_MIGRATIONS) {
    const property = config.property('experimental', migration.propertyName)

    if (!property) continue

    pushDiagnostic(
      diagnostics,
      createDiagnostic(
        options.directory,
        options.rules,
        'astro-doctor/no-legacy-astro-7-experimental-flags',
        projectPath,
        migration.message,
        getLocationAtIndex(content, property.index),
        migration.propertyName
      )
    )
  }

  for (const propertyName of ['remarkPlugins', 'rehypePlugins', 'remarkRehype']) {
    const property = config.property('markdown', propertyName)

    if (!property?.value || !hasMarkdownOptions(property.value)) continue

    pushDiagnostic(
      diagnostics,
      createDiagnostic(
        options.directory,
        options.rules,
        'astro-doctor/no-legacy-astro-7-markdown',
        projectPath,
        `Astro 7 deprecated markdown.${propertyName}. To keep using it, install @astrojs/markdown-remark and move ${propertyName} into markdown.processor: unified({ ... }).`,
        getLocationAtIndex(content, property.index),
        propertyName
      )
    )
  }
}

const auditRemovedAstroDb = (options: ProjectAuditOptions, diagnostics: Diagnostic[]): void => {
  const content = readProjectFile(options.directory, PACKAGE_FILE_NAME)

  if (!content?.includes('@astrojs/db')) return

  const manifest = parseStaticConfig(PACKAGE_FILE_NAME, content)
  const dependency =
    manifest?.property('dependencies', '@astrojs/db') ?? manifest?.property('devDependencies', '@astrojs/db')

  if (!dependency?.value || !typescript.isStringLiteral(dependency.value)) return

  pushDiagnostic(
    diagnostics,
    createDiagnostic(
      options.directory,
      options.rules,
      'astro-doctor/no-removed-astro-db',
      PACKAGE_FILE_NAME,
      'Astro 7 removed @astrojs/db. Migrate your data and queries to a supported database client, then remove the integration and dependency.',
      getLocationAtIndex(content, dependency.index)
    )
  )
}

const hasDefaultExport = (maskedContent: string): boolean => {
  if (/(?:^|[;\r\n}])\s*export\s+default\s+(?!(?:interface|type|declare)\b)/u.test(maskedContent)) {
    return true
  }

  const namedExportPattern = /(?:^|[;\r\n}])\s*export\s*(?!type\b)\{([^}]*)\}/gu

  return [...maskedContent.matchAll(namedExportPattern)].some(namedExportMatch =>
    (namedExportMatch[1] ?? '').split(',').some(exportSpecifier => {
      const normalizedSpecifier = exportSpecifier.trim()

      const isInlineTypeOnlyExport = /^type\s+[A-Za-z_$][\w$]*\s+as\s+default\b/u.test(normalizedSpecifier)

      return !isInlineTypeOnlyExport && /^(?:default\b|[A-Za-z_$][\w$]*\s+as\s+default\b)/u.test(normalizedSpecifier)
    })
  )
}

const getFetchEntrypointProjectPaths = (
  rootDirectory: string,
  astroConfig: AstroConfigFile | undefined
): string[] | undefined => {
  if (astroConfig === undefined) return [...ASTRO_FETCH_ENTRYPOINT_FILE_NAMES]

  const { config } = astroConfig

  if (!config) return undefined

  const sourceDirectory = getStaticConfigValue(config, 'srcDir', DEFAULT_ASTRO_SOURCE_DIRECTORY)

  if (sourceDirectory === undefined || sourceDirectory === null) return undefined

  const fetchFileName = getStaticConfigValue(config, 'fetchFile', DEFAULT_ASTRO_FETCH_FILE_NAME)

  if (fetchFileName === undefined) return undefined

  if (fetchFileName === null) return []

  const fetchEntrypointPath = resolve(rootDirectory, sourceDirectory, fetchFileName)
  const fetchEntrypointBaseProjectPath = toProjectPath(rootDirectory, fetchEntrypointPath)

  return extname(fetchFileName).length > 0
    ? [fetchEntrypointBaseProjectPath]
    : ASTRO_FETCH_ENTRYPOINT_EXTENSIONS.map(extension => `${fetchEntrypointBaseProjectPath}${extension}`)
}

const auditFetchEntrypoint = (
  options: ProjectAuditOptions,
  selectedProjectPaths: Set<string> | undefined,
  astroConfig: AstroConfigFile | undefined,
  diagnostics: Diagnostic[]
): void => {
  const fetchEntrypointProjectPaths = getFetchEntrypointProjectPaths(options.directory, astroConfig)

  if (fetchEntrypointProjectPaths === undefined) return

  const fetchEntrypointProjectPath = findExistingProjectFile(options.directory, fetchEntrypointProjectPaths)

  if (fetchEntrypointProjectPath === undefined) return

  const selectableProjectPaths = [PACKAGE_FILE_NAME, fetchEntrypointProjectPath]

  if (astroConfig) selectableProjectPaths.push(astroConfig.projectPath)

  if (!isAnySelected(selectedProjectPaths, selectableProjectPaths)) return

  const fetchEntrypointContent = readProjectFile(options.directory, fetchEntrypointProjectPath)

  if (fetchEntrypointContent === undefined || hasDefaultExport(maskCodeLiterals(fetchEntrypointContent))) {
    return
  }

  pushDiagnostic(
    diagnostics,
    createDiagnostic(
      options.directory,
      options.rules,
      'astro-doctor/require-fetch-default-export',
      fetchEntrypointProjectPath,
      'Astro 7 reserves src/fetch.* for advanced routing. Default-export a Fetchable handler, configure a different fetchFile, or set fetchFile to null if this is a utility module.'
    )
  )
}

const getActionProjectPaths = (
  options: ProjectAuditOptions,
  selectedProjectPaths: Set<string> | undefined
): string[] => {
  if (!isSelectedByPrefix(selectedProjectPaths, `${ACTIONS_DIRECTORY_NAME}/`)) return []

  return globSync(ACTION_FILE_GLOB, {
    cwd: options.directory,
    nodir: true,
    posix: true,
    ignore: buildIgnorePatterns(options.ignore)
  })
    .filter(projectPath => isSelected(selectedProjectPaths, projectPath))
    .sort()
}

const getDefineActionIdentifiers = (actionFileContent: string): string[] => {
  const defineActionIdentifiers: string[] = []

  const defineActionImportPattern = /import\s*\{([^}]*)\}\s*from\s*(['"])astro:actions\2/gu

  for (const importMatch of actionFileContent.matchAll(defineActionImportPattern)) {
    const importedNames = importMatch[1] ?? ''

    for (const importedName of importedNames.split(',')) {
      const defineActionImportMatch = /^\s*defineAction(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*$/u.exec(importedName)

      if (defineActionImportMatch !== null) {
        defineActionIdentifiers.push(defineActionImportMatch[1] ?? 'defineAction')
      }
    }
  }

  return defineActionIdentifiers
}

const actionConsumesUncheckedInput = (
  actionFileContent: string,
  maskedContent: string,
  actionObjectRange: ObjectRange
): boolean => {
  if (hasTopLevelProperty(maskedContent, actionObjectRange, 'input')) return false

  const acceptPropertyIndex = findTopLevelPropertyIndex(maskedContent, actionObjectRange, 'accept')

  if (
    acceptPropertyIndex !== undefined &&
    /^accept\s*:\s*(['"])form\1/u.test(actionFileContent.slice(acceptPropertyIndex))
  ) {
    return false
  }

  const handlerPropertyIndex = findTopLevelPropertyIndex(maskedContent, actionObjectRange, 'handler')

  if (handlerPropertyIndex === undefined) return false

  const handlerContent = actionFileContent.slice(handlerPropertyIndex, actionObjectRange.closingIndex)

  const handlerInputMatch =
    /^handler\s*:\s*(?:async\s+)?(?:function\s*)?\(\s*([^,\s)]*)/u.exec(handlerContent) ??
    /^handler\s*:\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/u.exec(handlerContent)

  const handlerInput = handlerInputMatch?.[1] ?? ''

  return handlerInput.length > 0 && !handlerInput.startsWith('_')
}

const getActionWithoutInputIndices = (actionFileContent: string): number[] => {
  const maskedContent = maskCodeLiterals(actionFileContent)
  const missingInputIndices: number[] = []
  const defineActionIdentifiers = getDefineActionIdentifiers(actionFileContent)

  if (defineActionIdentifiers.length === 0) return missingInputIndices

  const defineActionPattern = new RegExp(`\\b(?:${defineActionIdentifiers.join('|')})\\s*\\(`, 'gu')

  for (const defineActionMatch of maskedContent.matchAll(defineActionPattern)) {
    const callOpeningIndex = defineActionMatch.index + defineActionMatch[0].lastIndexOf('(')
    const objectOpeningIndex = findNextNonWhitespaceIndex(maskedContent, callOpeningIndex + 1)
    const actionObjectRange = findObjectRange(maskedContent, objectOpeningIndex)

    if (
      actionObjectRange !== undefined &&
      actionConsumesUncheckedInput(actionFileContent, maskedContent, actionObjectRange)
    ) {
      missingInputIndices.push(defineActionMatch.index)
    }
  }

  return missingInputIndices
}

const auditActionInputSchemas = (
  options: ProjectAuditOptions,
  selectedProjectPaths: Set<string> | undefined,
  diagnostics: Diagnostic[]
): void => {
  for (const actionProjectPath of getActionProjectPaths(options, selectedProjectPaths)) {
    const actionFileContent = readProjectFile(options.directory, actionProjectPath)

    if (actionFileContent === undefined) continue

    for (const actionIndex of getActionWithoutInputIndices(actionFileContent)) {
      pushDiagnostic(
        diagnostics,
        createDiagnostic(
          options.directory,
          options.rules,
          'astro-doctor/require-action-input-schema',
          actionProjectPath,
          'Add an input schema to this action so untrusted input is validated before the handler runs.',
          getLocationAtIndex(actionFileContent, actionIndex)
        )
      )
    }
  }
}

const getProjectAstroFiles = (options: ProjectAuditOptions): string[] =>
  options.files === undefined
    ? [...(options.astroFiles ?? [])]
    : globSync(ASTRO_FILE_GLOB, {
        cwd: options.directory,
        absolute: true,
        nodir: true,
        ignore: buildIgnorePatterns(options.ignore)
      }).sort()

const getSourceDirectory = (directory: string, astroConfig?: AstroConfigFile): string | undefined => {
  if (astroConfig && !astroConfig.config) return undefined

  const sourceDirectory = astroConfig?.config
    ? getStaticConfigValue(astroConfig.config, 'srcDir', DEFAULT_ASTRO_SOURCE_DIRECTORY)
    : DEFAULT_ASTRO_SOURCE_DIRECTORY

  if (sourceDirectory === undefined || sourceDirectory === null) return undefined

  const absolutePath = resolve(directory, sourceDirectory)

  return isFileInDirectory(absolutePath, directory) ? absolutePath : undefined
}

const isPageRoute = (filePath: string, sourceDirectory: string): boolean => {
  const pageDirectory = resolve(sourceDirectory, 'pages')

  return (
    isFileInDirectory(filePath, pageDirectory) &&
    !toProjectPath(pageDirectory, filePath)
      .split('/')
      .some(segment => segment.startsWith('_'))
  )
}

const getEndpointFiles = (directory: string, sourceDirectory: string, ignore?: readonly string[]): string[] => {
  const pages = toProjectPath(directory, resolve(sourceDirectory, 'pages'))

  return globSync(`${escapeGlob(pages)}/**/*.{js,ts}`, {
    cwd: directory,
    absolute: true,
    nodir: true,
    ignore: buildIgnorePatterns(ignore)
  })
    .filter(filePath => isPageRoute(filePath, sourceDirectory))
    .sort()
}

const auditServerAdapter = (
  options: ProjectAuditOptions,
  selectedProjectPaths: Set<string> | undefined,
  astroConfig: AstroConfigFile | undefined,
  diagnostics: Diagnostic[]
): void => {
  if (!getEffectiveSeverity(SERVER_ADAPTER_RULE, options.rules)) return

  const { directory, rules } = options
  const configSelected = astroConfig !== undefined && isSelected(selectedProjectPaths, astroConfig.projectPath)

  if (astroConfig) {
    const { config, projectPath, content } = astroConfig

    if (!config?.integrations) return
    if (
      config.integrations.some(
        integration => !integration.moduleName || !INTEGRATIONS_WITHOUT_ADAPTERS.has(integration.moduleName)
      )
    ) {
      return
    }

    const adapter = config.property('adapter')

    if (adapter !== MISSING_PROPERTY && adapter?.value?.kind !== typescript.SyntaxKind.NullKeyword) return

    const output = config.property('output')

    if (output?.value && typescript.isStringLiteralLike(output.value) && output.value.text === 'server') {
      if (!configSelected) return

      pushDiagnostic(
        diagnostics,
        createDiagnostic(
          directory,
          rules,
          SERVER_ADAPTER_RULE,
          projectPath,
          'Server output requires an adapter. Configure one for your deployment target or use static output.',
          getLocationAtIndex(content, output.index)
        )
      )

      return
    }
  }

  const sourceDirectory = getSourceDirectory(directory, astroConfig)

  if (!sourceDirectory) return

  const astroFiles = configSelected ? getProjectAstroFiles(options) : (options.astroFiles ?? [])
  const endpoints = getEndpointFiles(directory, sourceDirectory, options.ignore)

  for (const filePath of [...astroFiles, ...endpoints]) {
    if (!isFileInDirectory(filePath, sourceDirectory)) continue

    const projectPath = toProjectPath(directory, filePath)

    if (!configSelected && !isSelected(selectedProjectPaths, projectPath)) continue

    const content = readFileSync(filePath, 'utf8')
    const usage = getServerRenderingFeature(
      content,
      filePath.endsWith('.astro'),
      isPageRoute(filePath, sourceDirectory)
    )

    if (!usage) continue

    pushDiagnostic(
      diagnostics,
      createDiagnostic(
        directory,
        rules,
        SERVER_ADAPTER_RULE,
        projectPath,
        `${usage.feature} requires on-demand rendering. Configure an adapter for your deployment target in astro.config.*.`,
        getLocationAtIndex(content, usage.index)
      )
    )

    return
  }
}

const projectUsesClientRouter = (options: ProjectAuditOptions): boolean =>
  getProjectAstroFiles(options).some(astroFilePath => readFileSync(astroFilePath, 'utf8').includes('<ClientRouter'))

const auditClientRouterScriptLifecycle = (options: ProjectAuditOptions, diagnostics: Diagnostic[]): void => {
  if (!options.astroFiles?.length || !projectUsesClientRouter(options)) return

  for (const astroFilePath of options.astroFiles) {
    const astroFileContent = readFileSync(astroFilePath, 'utf8')
    const scriptPattern = /<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/giu

    const domContentLoadedPattern = /\b(?:document|window)\s*\.\s*addEventListener\s*\(\s*(['"])DOMContentLoaded\1/u

    for (const scriptMatch of astroFileContent.matchAll(scriptPattern)) {
      const lifecycleEventMatch = domContentLoadedPattern.exec(scriptMatch[0])

      if (lifecycleEventMatch?.index === undefined) continue

      const lifecycleEventIndex =
        scriptMatch.index + lifecycleEventMatch.index + lifecycleEventMatch[0].lastIndexOf('DOMContentLoaded')

      const projectPath = toProjectPath(options.directory, astroFilePath)

      pushDiagnostic(
        diagnostics,
        createDiagnostic(
          options.directory,
          options.rules,
          'astro-doctor/require-client-router-script-lifecycle',
          projectPath,
          "DOMContentLoaded only runs on the initial page load with ClientRouter. Initialize on 'astro:page-load' instead.",
          getLocationAtIndex(astroFileContent, lifecycleEventIndex)
        )
      )
    }
  }
}

const getEnvExampleVariables = (content: string): Map<string, number> => {
  const indices = new Map<string, number>()
  for (const match of content.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_]\w*)[ \t]*=/gmu)) {
    const name = match[1]
    if (name && !indices.has(name)) indices.set(name, match.index + match[0].lastIndexOf(name))
  }
  return indices
}

const auditEnvExample = (
  options: ProjectAuditOptions,
  selectedProjectPaths: Set<string> | undefined,
  diagnostics: Diagnostic[]
): void => {
  if (!isSelected(selectedProjectPaths, ENV_EXAMPLE_FILE_NAME)) return

  const envExampleContent = readProjectFile(options.directory, ENV_EXAMPLE_FILE_NAME)

  if (envExampleContent === undefined) return

  for (const [variableName, index] of getEnvExampleVariables(envExampleContent)) {
    if (!isPublicSecretEnv(variableName)) continue

    pushDiagnostic(
      diagnostics,
      createDiagnostic(
        options.directory,
        options.rules,
        'astro-doctor/no-public-secret-env',
        ENV_EXAMPLE_FILE_NAME,
        `${variableName} is declared as public but looks like a secret. PUBLIC_ variables are exposed to client-side code.`,
        getLocationAtIndex(envExampleContent, index),
        variableName
      )
    )
  }
}

const getMissingEnvVariables = (envExampleContent: string, astroConfig: AstroConfigFile | undefined): Set<string> =>
  new Set(
    [...getEnvExampleVariables(envExampleContent).keys()].filter(
      name => !astroConfig || astroConfig.config?.property('env', 'schema', name) === MISSING_PROPERTY
    )
  )

const getEnvReaderFiles = (options: ProjectAuditOptions, astroConfig: AstroConfigFile | undefined): string[] => {
  const sourceDirectory = getSourceDirectory(options.directory, astroConfig)
  if (!sourceDirectory) return []

  const source = escapeGlob(toProjectPath(options.directory, sourceDirectory) || '.')
  return globSync(`${source}/**/*{.astro,${APP_SOURCE_EXTENSIONS.join(',')}}`, {
    cwd: options.directory,
    absolute: true,
    nodir: true,
    ignore: [...buildIgnorePatterns(options.ignore), '**/*.{test,spec,d}.*', '**/{tests,__tests__}/**']
  })
}

const auditEnvSchema = (
  options: ProjectAuditOptions,
  astroConfig: AstroConfigFile | undefined,
  selectedReaders: ReadonlySet<string> | undefined,
  diagnostics: Diagnostic[]
): void => {
  if (!getEffectiveSeverity('astro-doctor/prefer-env-schema', options.rules)) return
  const envExampleContent = readProjectFile(options.directory, ENV_EXAMPLE_FILE_NAME)
  if (envExampleContent === undefined) return

  const variables = getMissingEnvVariables(envExampleContent, astroConfig)
  if (!variables.size) return

  const files = getEnvReaderFiles(options, astroConfig)
  const missing = new Set<string>()
  for (const file of files) {
    if (selectedReaders && !selectedReaders.has(toProjectPath(options.directory, file))) continue
    const content = readProjectFile(options.directory, file) ?? ''
    for (const name of getDocumentedEnvReads(file, content, variables)) missing.add(name)
    if (missing.size === variables.size) break
  }

  for (const [name, index] of getEnvExampleVariables(envExampleContent)) {
    if (!missing.has(name)) continue
    pushDiagnostic(
      diagnostics,
      createDiagnostic(
        options.directory,
        options.rules,
        'astro-doctor/prefer-env-schema',
        ENV_EXAMPLE_FILE_NAME,
        `Add ${name} to env.schema in the Astro config so Astro can validate it when your app reads it.`,
        getLocationAtIndex(envExampleContent, index),
        name
      )
    )
  }
}

const hasContentEntries = (options: ProjectAuditOptions): boolean =>
  globSync(`${CONTENT_DIRECTORY_NAME}/**/*.{md,mdx,mdoc,markdown,json,yaml,yml,toml}`, {
    cwd: options.directory,
    nodir: true,
    ignore: buildIgnorePatterns(options.ignore)
  }).length > 0

const auditContentConfig = (
  options: ProjectAuditOptions,
  selectedProjectPaths: Set<string> | undefined,
  diagnostics: Diagnostic[]
): void => {
  if (!isSelectedByPrefix(selectedProjectPaths, `${CONTENT_DIRECTORY_NAME}/`)) return

  if (!hasContentEntries(options)) return

  const contentConfigProjectPath = findExistingProjectFile(options.directory, CONTENT_CONFIG_FILE_NAMES)

  if (contentConfigProjectPath !== undefined) return

  pushDiagnostic(
    diagnostics,
    createDiagnostic(
      options.directory,
      options.rules,
      'astro-doctor/require-content-config',
      CONTENT_DIRECTORY_NAME,
      'Add a content config with defineCollection() so content entries are typed and validated.'
    )
  )
}

export const isProjectAuditDiscoveryPath = (
  directory: string,
  filePath: string,
  ignore?: readonly string[]
): boolean => {
  const projectPath = toProjectPath(directory, filePath)
  const astroConfig = readAstroConfig(directory)
  const fetchPaths = isAstro7Project(directory) ? getFetchEntrypointProjectPaths(directory, astroConfig) : undefined
  const sourceDirectory = getSourceDirectory(directory, astroConfig)

  if (
    sourceDirectory &&
    isPageRoute(resolve(directory, filePath), sourceDirectory) &&
    getEndpointFiles(directory, sourceDirectory, ignore).includes(resolve(directory, filePath))
  ) {
    return true
  }

  const discoveryPaths = [
    PACKAGE_FILE_NAME,
    ...COMPETING_LOCK_FILE_NAMES,
    ENV_EXAMPLE_FILE_NAME,
    astroConfig?.projectPath,
    findExistingProjectFile(directory, CONTENT_CONFIG_FILE_NAMES),
    findExistingProjectFile(directory, fetchPaths ?? []),
    ...getActionProjectPaths({ directory, ignore }, undefined)
  ]

  if (discoveryPaths.includes(projectPath) || projectPath.startsWith(`${CONTENT_DIRECTORY_NAME}/`)) return true
  if (!APP_SOURCE_EXTENSIONS.includes(extname(projectPath))) return false

  const envExampleContent = readProjectFile(directory, ENV_EXAMPLE_FILE_NAME)
  return (
    envExampleContent !== undefined &&
    getMissingEnvVariables(envExampleContent, astroConfig).size > 0 &&
    getEnvReaderFiles({ directory, ignore }, astroConfig).includes(resolve(directory, filePath))
  )
}

export const auditProject = (options: ProjectAuditOptions): Diagnostic[] => {
  const selectedProjectPaths = getSelectedProjectPaths(options.directory, options.files)
  const diagnostics: Diagnostic[] = []

  auditPackageManager(options, selectedProjectPaths, diagnostics)

  const astroConfig = readAstroConfig(options.directory)
  const configSelected = astroConfig !== undefined && isSelected(selectedProjectPaths, astroConfig.projectPath)

  if (configSelected) {
    auditAstroSecurityConfig(options, astroConfig, diagnostics)
    auditSitemapSite(options, astroConfig, diagnostics)
  }

  auditServerAdapter(options, selectedProjectPaths, astroConfig, diagnostics)

  if (isAstro7Project(options.directory)) {
    const packageSelected = isSelected(selectedProjectPaths, PACKAGE_FILE_NAME)

    if (packageSelected) auditRemovedAstroDb(options, diagnostics)

    if (astroConfig && (configSelected || packageSelected)) auditAstro7Config(options, astroConfig, diagnostics)

    auditFetchEntrypoint(options, selectedProjectPaths, astroConfig, diagnostics)
  }

  auditActionInputSchemas(options, selectedProjectPaths, diagnostics)

  auditClientRouterScriptLifecycle(options, diagnostics)

  auditEnvExample(options, selectedProjectPaths, diagnostics)

  const checkAllReaders = configSelected || isSelected(selectedProjectPaths, ENV_EXAMPLE_FILE_NAME)
  auditEnvSchema(options, astroConfig, checkAllReaders ? undefined : selectedProjectPaths, diagnostics)

  auditContentConfig(options, selectedProjectPaths, diagnostics)

  return diagnostics
}
