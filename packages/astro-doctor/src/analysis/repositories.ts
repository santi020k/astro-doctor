import { existsSync, realpathSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

import { escape as escapeGlob, glob } from 'glob'

import { ASTRO_CONFIG_FILE_NAMES, REPOSITORY_GROUP_DIRECTORY_DEPTH } from '../constants.js'
import { discoverWorkspacePackages, getWorkspacePatterns, isAstroProject } from '../multi-project.js'
import { buildIgnorePatterns, discoverAstroFiles } from '../scanner/file-discovery.js'
import { findGitRepositories } from '../utils/find-git-repositories.js'
import { getBuildSettings } from '../utils/get-build-settings.js'
import { getConfiguredException } from '../utils/get-configured-exception.js'
import { getDeclaredDependencyVersion } from '../utils/get-declared-dependency-version.js'
import { getNestedProjectPatterns } from '../utils/get-nested-project-patterns.js'
import { isFileInDirectory } from '../utils/is-file-in-directory.js'
import { readDoctorActions } from '../utils/read-doctor-actions.js'
import { readInstalledPackage } from '../utils/read-installed-package.js'
import { type PackageManifest, readPackageManifest } from '../utils/read-package-manifest.js'
import { scanRepositoryApp } from '../utils/scan-repository-app.js'

import type { SiteIssue } from './built-site.js'

interface Repository {
  readonly directory: string
  readonly actions: ReturnType<typeof readDoctorActions>
}

interface RepositoryIssue extends SiteIssue {
  readonly configuredOff?: string
}

interface FindingGroup {
  readonly ruleId: string
  readonly directory: string
  count: number
}

interface Project {
  readonly directory: string
  readonly repository: string
  readonly kind: 'app' | 'library' | 'empty' | 'dependency'
  readonly astroFiles: number
  readonly outDir: string
  readonly build: 'ready' | 'missing' | 'no-html' | 'outside-repository' | 'not-applicable'
  readonly tools: ReturnType<typeof readTools>
  readonly scripts: ReturnType<typeof readScripts>
  readonly scan?: {
    readonly scope: 'project' | 'templates'
    readonly score: number
    readonly rules: Record<string, number>
    readonly configuredOff: Record<string, number>
    readonly groups: FindingGroup[]
    readonly errors: number
    readonly warnings: number
  }
}

interface Inventory {
  readonly repositories: Repository[]
  readonly projects: Project[]
  readonly issues: RepositoryIssue[]
}

const relativePath = (root: string, path: string) => relative(root, path).replaceAll('\\', '/') || '.'

const readTools = (directory: string, root: string, manifest: PackageManifest | undefined) => {
  const repository = directory === root ? manifest : readPackageManifest(join(root, 'package.json'))
  const local = { ...manifest, devDependencies: { ...manifest?.peerDependencies, ...manifest?.devDependencies } }
  const dependency = (name: string) => {
    const declared =
      getDeclaredDependencyVersion(name, directory, local) ?? getDeclaredDependencyVersion(name, root, repository)
    if (!declared) return
    return { declared, installed: readInstalledPackage(directory, name)?.version }
  }
  return {
    astro: dependency('astro'),
    cli: dependency('@santi020k/astro-doctor'),
    plugin: dependency('@santi020k/eslint-plugin-astro-doctor'),
    pawl: dependency('@santi020k/pawl')
  }
}

const readScripts = (directory: string, root: string) =>
  [...new Set([root, directory])].flatMap(location => {
    const manifest = readPackageManifest(join(location, 'package.json'))
    return Object.entries(manifest?.scripts ?? {}).flatMap(([name, command]) => {
      if (typeof command !== 'string' || !/(?:^|\s)astro-doctor(?:\s|$)/u.test(command)) return []
      const option = (key: string) => new RegExp(`(?:^|\\s)--${key}(?:=|\\s+)([\\w.-]+)`, 'u').exec(command)?.[1]
      return [
        {
          directory: relativePath(root, location),
          name,
          failOn: option('fail-on'),
          threshold: option('threshold'),
          preset: option('preset'),
          requireFiles: /(?:^|\s)--require-files(?:\s|$)/u.test(command)
        }
      ]
    })
  })

const buildStatus = async (root: string, output: string): Promise<Project['build']> => {
  if (!isFileInDirectory(output, root)) return 'outside-repository'
  if (!existsSync(output)) return 'missing'
  if (!isFileInDirectory(realpathSync(output), realpathSync(root))) return 'outside-repository'
  const pages = await glob('**/*.html', { cwd: output, nodir: true, ignore: '**/node_modules/**' })
  return pages.length ? 'ready' : 'no-html'
}

interface ProjectContext {
  readonly parent: string
  readonly root: string
  readonly directory: string
  readonly directories: readonly string[]
  readonly exclusions: readonly string[]
  readonly scan: boolean
  readonly includeLibraries: boolean
  readonly issues: RepositoryIssue[]
}

const inspectProject = async ({
  parent,
  root,
  directory,
  directories,
  exclusions,
  scan,
  includeLibraries,
  issues
}: ProjectContext): Promise<Project> => {
  const manifest = readPackageManifest(join(directory, 'package.json'))
  const ignore = getNestedProjectPatterns(directory, directories)
  ignore.push(...exclusions)
  const files = await discoverAstroFiles(directory, ignore)
  const routes = existsSync(join(directory, 'src/pages')) || existsSync(join(directory, 'src/content'))
  const app =
    routes ||
    ASTRO_CONFIG_FILE_NAMES.some(name => existsSync(join(directory, name))) ||
    Object.values(manifest?.scripts ?? {}).some(
      command =>
        typeof command === 'string' &&
        !/\bcd\s/u.test(command) &&
        /(?:^|&&|\|\||;)\s*(?:\w+=\S+\s+)*(?:(?:pnpm|npm|yarn|bun)(?:\s+exec)?\s+|npx\s+)?astro\s+(?:dev|build|preview)\b/u.test(
          command
        )
    )
  let kind: Project['kind'] = files.length ? 'library' : 'dependency'
  if (app) kind = files.length || routes ? 'app' : 'empty'
  const { output, origin, configPath } = getBuildSettings(directory)
  const build = kind === 'app' ? await buildStatus(root, output) : 'not-applicable'
  const filePath = relativePath(parent, join(directory, 'package.json'))
  if (!origin && configPath)
    issues.push({
      filePath: relativePath(parent, join(directory, configPath)),
      code: 'invalid-site',
      severity: 'error',
      message: 'Set site to an absolute HTTP or HTTPS URL in the Astro config.'
    })
  if (kind === 'empty')
    issues.push({
      filePath,
      code: 'empty-app',
      severity: 'warning',
      message: 'No Astro sources found. Check sparse checkout settings and enable --require-files in CI.'
    })
  if (kind === 'app' && build !== 'ready')
    issues.push({
      filePath,
      code: 'missing-build',
      severity: 'warning',
      message: `No local HTML build verified in ${relativePath(directory, output)} (${build}).`
    })
  const project: Project = {
    directory: relativePath(parent, directory),
    repository: relativePath(parent, root),
    kind,
    astroFiles: files.length,
    outDir: relativePath(directory, output),
    build,
    tools: readTools(directory, root, manifest),
    scripts: readScripts(directory, root)
  }
  const templateScan = includeLibraries && kind === 'library'
  if (!scan || (kind !== 'app' && !templateScan)) return project
  const templateFiles = templateScan ? files : undefined
  const result = await scanRepositoryApp(directory, ignore, templateFiles).catch((error: unknown) => {
    issues.push({
      filePath,
      code: 'project-scan-failed',
      severity: 'error',
      message: error instanceof Error ? error.message : 'Source scan failed.'
    })
    return null
  })
  if (!result) return project
  const rules: Record<string, number> = {}
  const configuredOff: Record<string, number> = {}
  const groups = new Map<string, FindingGroup>()
  const exceptionFor = getConfiguredException(root, directory)
  for (const diagnostic of result.diagnostics) {
    const { ruleId, severity, message, line, column } = diagnostic
    rules[ruleId] = (rules[ruleId] ?? 0) + 1
    const exception = exceptionFor(diagnostic)
    if (exception) configuredOff[ruleId] = (configuredOff[ruleId] ?? 0) + 1
    const folder = relativePath(directory, dirname(diagnostic.filePath))
      .split('/')
      .slice(0, REPOSITORY_GROUP_DIRECTORY_DEPTH)
      .join('/')
    const key = `${ruleId}/${folder}`
    const group = groups.get(key) ?? { ruleId, directory: folder, count: 0 }
    group.count += 1
    groups.set(key, group)
    issues.push({
      filePath: relativePath(parent, diagnostic.filePath),
      code: ruleId,
      severity,
      message,
      line,
      column,
      ...(exception ? { configuredOff: relativePath(parent, exception) } : {})
    })
  }
  return {
    ...project,
    scan: {
      scope: templateScan ? 'templates' : 'project',
      rules,
      configuredOff,
      groups: [...groups.values()].filter(group => group.count > 1),
      score: result.score,
      errors: result.errorCount,
      warnings: result.warningCount
    }
  }
}

const isCandidate = (directory: string): boolean =>
  isAstroProject(directory) || Boolean(readPackageManifest(join(directory, 'package.json'))?.peerDependencies?.astro)

export const analyzeRepositories = async (
  parent: string,
  scan = false,
  includeLibraries = false
): Promise<Inventory> => {
  const repositories: Repository[] = []
  const projects: Project[] = []
  const issues: RepositoryIssue[] = []
  const failure = (directory: string, error: unknown) => {
    issues.push({
      code: 'project-audit-failed',
      filePath: relativePath(parent, join(directory, 'package.json')),
      severity: 'error',
      message: error instanceof Error ? error.message : 'Could not inspect this project.'
    })
  }
  await Array.fromAsync(findGitRepositories(parent), async root => {
    try {
      const workspace = await discoverWorkspacePackages(root)
      const candidates = new Set(workspace.map(project => project.directory).filter(isCandidate))
      const exclusions = getWorkspacePatterns(root)
        .filter(pattern => pattern.startsWith('!'))
        .map(pattern => `${escapeGlob(root.replaceAll('\\', '/'))}/${pattern.slice(1).replace(/^\.\//u, '')}`)
        .flatMap(pattern => [pattern, `${pattern}/**`])
      const configs = await glob(
        ASTRO_CONFIG_FILE_NAMES.map(name => `**/${name}`),
        {
          cwd: root,
          nodir: true,
          ignore: buildIgnorePatterns(exclusions)
        }
      )
      for (const config of configs) {
        const directory = join(root, dirname(config))
        if (existsSync(join(directory, 'package.json'))) candidates.add(directory)
      }
      if (
        !existsSync(join(root, 'pnpm-workspace.yaml')) &&
        !readPackageManifest(join(root, 'package.json'))?.workspaces
      ) {
        const folders = await glob(['apps/*', 'packages/*', 'website', 'web', 'docs'], {
          cwd: root,
          withFileTypes: true
        })
        for (const folder of folders) {
          const path = join(root, folder.relative())
          if (folder.isDirectory() && isCandidate(path)) candidates.add(path)
        }
      }
      if (isCandidate(root)) candidates.add(root)
      const directories = [...candidates]
        .filter(path => isFileInDirectory(path, root) && isFileInDirectory(realpathSync(path), realpathSync(root)))
        .sort()
      if (!directories.length) return
      repositories.push({ directory: relativePath(parent, root), actions: readDoctorActions(root) })
      await Array.fromAsync(directories, async directory => {
        try {
          projects.push(
            await inspectProject({ parent, root, directory, directories, exclusions, scan, includeLibraries, issues })
          )
        } catch (error) {
          failure(directory, error)
        }
      })
    } catch (error) {
      failure(root, error)
    }
  })
  return { repositories, projects, issues }
}

export const formatRepositories = (report: Inventory): string => {
  const lines = [
    `${report.repositories.length} Astro repositories · ${report.projects.length} projects · ${report.issues.length} findings`
  ]
  for (const repository of report.repositories) {
    lines.push('', repository.directory)
    for (const action of repository.actions)
      lines.push(
        `  Action @${action.version} · ${action.filePath} · fail on ${action.failOn ?? 'default'}${action.diffOnly ? ' · diff only' : ''}`
      )
    for (const project of report.projects.filter(item => item.repository === repository.directory)) {
      const tools = Object.entries(project.tools).flatMap(([name, value]) =>
        value ? [`${name} ${value.installed ?? value.declared}`] : []
      )
      const templates = project.astroFiles === 1 ? '1 template' : `${project.astroFiles} templates`
      const build = project.build === 'not-applicable' ? '' : ` · ${project.outDir} ${project.build}`
      lines.push(`  ${project.directory} · ${project.kind} · ${templates}${build}`)
      if (tools.length) lines.push(`    ${tools.join(' · ')}`)
      for (const script of project.scripts)
        lines.push(
          `    ${script.name} · ${script.preset ?? 'default'} · fail on ${script.failOn ?? 'default'}${script.threshold ? ` · threshold ${script.threshold}` : ''}`
        )
      if (!project.scan) continue
      const scope = project.scan.scope === 'templates' ? 'Template checks · ' : ''
      lines.push(
        `    ${scope}${project.scan.score}/100 · ${project.scan.errors} errors · ${project.scan.warnings} warnings`
      )
      for (const [rule, count] of Object.entries(project.scan.rules)) {
        const exceptions = project.scan.configuredOff[rule]
        lines.push(`    ${rule} × ${count}${exceptions ? ` · ${exceptions} configured off` : ''}`)
        const groups = project.scan.groups.filter(group => group.ruleId === rule)
        for (const group of groups) lines.push(`      ${group.directory} × ${group.count}`)
      }
    }
  }
  for (const issue of report.issues.filter(item => !item.code.includes('/')))
    lines.push(`${issue.filePath}  ${issue.severity}  ${issue.code}  ${issue.message}`)
  return lines.join('\n')
}
