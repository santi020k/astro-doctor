import { join, relative, resolve } from 'node:path'

import { satisfies, valid, validRange } from 'semver'

import { autoDiscoverAstroProjects, isAstroProject } from './multi-project.js'
import { getDeclaredAstroVersion } from './utils/get-declared-astro-version.js'
import { readInstalledPackage } from './utils/read-installed-package.js'
import { type PackageManifest, readPackageManifest } from './utils/read-package-manifest.js'

interface EnvironmentCheck {
  readonly kind: 'manifest' | 'node' | 'astro' | 'peer'
  readonly source: string
  readonly status: 'pass' | 'fail' | 'skip'
  readonly message: string
  readonly actual?: string
  readonly required?: string
}

interface ProjectEnvironment {
  readonly directory: string
  readonly astroVersion: string | null
  readonly checks: readonly EnvironmentCheck[]
}

interface EnvironmentReport {
  readonly nodeVersion: string
  readonly projects: readonly ProjectEnvironment[]
}

const checkVersion = (
  kind: 'node' | 'astro' | 'peer',
  source: string,
  actual: string,
  required: unknown
): EnvironmentCheck => {
  const target = kind === 'node' ? 'Node.js' : 'Astro'

  if (typeof required !== 'string' || !required.trim() || !validRange(required)) {
    return { kind, source, actual, status: 'skip', message: `No verifiable ${target} range for ${source}.` }
  }

  const compatible = satisfies(actual, required)
  const labels = { node: 'Astro', astro: 'Project', peer: source }
  const label = source === 'project' && kind === 'node' ? 'Project' : labels[kind]
  const description = `${label} requires ${target} ${required}. Found ${actual}.`

  let message = description

  if (!compatible) {
    const advice = {
      node: 'Switch to a supported Node.js version.',
      astro: 'Reinstall dependencies or update the declared Astro version.',
      peer: `Choose a version of ${source} that supports Astro ${actual}.`
    }

    message = `${description} ${advice[kind]}`
  }

  return { kind, source, actual, required, status: compatible ? 'pass' : 'fail', message }
}

const checkPeers = (directory: string, project: PackageManifest, astroVersion: string): EnvironmentCheck[] => {
  const checks: EnvironmentCheck[] = []
  const dependencies = { ...project.dependencies, ...project.devDependencies }

  for (const source of Object.keys(dependencies).sort()) {
    if (source === 'astro') continue

    const installed = readInstalledPackage(directory, source)

    if (!installed) {
      checks.push({
        kind: 'peer',
        source,
        status: 'skip',
        message: `Cannot read ${source}. Install dependencies to check its Astro peer range.`
      })
    } else if (installed.peerDependencies?.astro !== undefined) {
      checks.push(checkVersion('peer', source, astroVersion, installed.peerDependencies.astro))
    }
  }

  return checks
}

const checkProject = (root: string, projectDirectory: string): ProjectEnvironment => {
  const directory = relative(root, projectDirectory).replaceAll('\\', '/') || '.'
  const project = readPackageManifest(join(projectDirectory, 'package.json'))

  if (!project) {
    return {
      directory,
      astroVersion: null,
      checks: [
        {
          kind: 'manifest',
          source: 'project',
          status: 'fail',
          message: 'Cannot read package.json. Run env from an Astro project with a valid manifest.'
        }
      ]
    }
  }

  const checks: EnvironmentCheck[] = []

  if (project.engines?.node !== undefined) {
    checks.push(checkVersion('node', 'project', process.versions.node, project.engines.node))
  }

  const astro = readInstalledPackage(projectDirectory, 'astro')
  const astroVersion = valid(astro?.version)

  if (astroVersion) {
    checks.push(
      checkVersion('astro', 'project', astroVersion, getDeclaredAstroVersion(projectDirectory, project)),
      checkVersion('node', 'astro', process.versions.node, astro?.engines?.node),
      ...checkPeers(projectDirectory, project, astroVersion)
    )
  } else {
    checks.push({
      kind: 'astro',
      source: 'project',
      status: 'fail',
      message: 'Cannot determine the installed Astro version. Install Astro and its dependencies in the project.'
    })
  }

  return { directory, astroVersion, checks }
}

export const inspectEnvironment = async (directory: string): Promise<EnvironmentReport> => {
  const root = resolve(directory)
  const workspace = await autoDiscoverAstroProjects(root)
  const directories = new Set(workspace.map(project => project.directory))

  if (directories.size === 0 || isAstroProject(root)) directories.add(root)

  const projects = [...directories].sort().map(project => checkProject(root, project))

  return { nodeVersion: process.versions.node, projects }
}

export const formatEnvironment = (report: EnvironmentReport): string => {
  const lines = [`Astro Doctor environment · Node.js ${report.nodeVersion}`]

  for (const project of report.projects) {
    lines.push('', `${project.directory} · Astro ${project.astroVersion ?? 'unavailable'}`)

    for (const check of project.checks) {
      lines.push(`  ${check.status.toUpperCase()}  ${check.message}`)
    }
  }

  return lines.join('\n')
}
