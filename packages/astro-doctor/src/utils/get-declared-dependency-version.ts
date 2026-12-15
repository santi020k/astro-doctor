import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { parseYAML } from 'confbox/yaml'

import { findPnpmWorkspaceDirectory } from './find-pnpm-workspace-directory.js'
import { isPlainObject } from './is-plain-object.js'
import type { PackageManifest } from './read-package-manifest.js'

const getNamedCatalog = (workspaceConfig: Record<string, unknown>, catalogName: string): unknown => {
  if (catalogName.length === 0) return workspaceConfig.catalog

  return isPlainObject(workspaceConfig.catalogs) ? workspaceConfig.catalogs[catalogName] : undefined
}

const getCatalogVersion = (
  rootDirectory: string,
  packageName: string,
  catalogReference: string
): string | undefined => {
  const workspaceDirectory = findPnpmWorkspaceDirectory(rootDirectory)

  if (workspaceDirectory === undefined) return undefined

  try {
    const workspaceConfig: unknown = parseYAML(readFileSync(resolve(workspaceDirectory, 'pnpm-workspace.yaml'), 'utf8'))

    if (!isPlainObject(workspaceConfig)) return undefined

    const catalogName = catalogReference.slice('catalog:'.length)
    const catalog = getNamedCatalog(workspaceConfig, catalogName)

    if (!isPlainObject(catalog)) return undefined

    const version = catalog[packageName]

    return typeof version === 'string' ? version : undefined
  } catch {
    return undefined
  }
}

export const getDeclaredDependencyVersion = (
  packageName: string,
  rootDirectory: string,
  projectManifest: PackageManifest | undefined
): string | undefined => {
  const declaredVersion =
    projectManifest?.dependencies?.[packageName] ?? projectManifest?.devDependencies?.[packageName]

  if (typeof declaredVersion !== 'string') return undefined

  return declaredVersion.startsWith('catalog:')
    ? (getCatalogVersion(rootDirectory, packageName, declaredVersion) ?? declaredVersion)
    : declaredVersion
}
