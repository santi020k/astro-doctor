import { readFileSync } from 'node:fs'

import { isPlainObject } from './is-plain-object.js'

export interface PackageManifest {
  readonly version?: string
  readonly workspaces?: unknown
  readonly scripts?: Record<string, unknown>
  readonly dependencies?: Record<string, unknown>
  readonly devDependencies?: Record<string, unknown>
  readonly peerDependencies?: Record<string, unknown>
  readonly engines?: Record<string, unknown>
}

export const readPackageManifest = (filePath: string): PackageManifest | undefined => {
  try {
    const manifest: unknown = JSON.parse(readFileSync(filePath, 'utf8'))

    if (!isPlainObject(manifest)) return undefined

    return {
      version: typeof manifest.version === 'string' ? manifest.version : undefined,
      workspaces: manifest.workspaces,
      scripts: isPlainObject(manifest.scripts) ? manifest.scripts : undefined,
      dependencies: isPlainObject(manifest.dependencies) ? manifest.dependencies : undefined,
      devDependencies: isPlainObject(manifest.devDependencies) ? manifest.devDependencies : undefined,
      peerDependencies: isPlainObject(manifest.peerDependencies) ? manifest.peerDependencies : undefined,
      engines: isPlainObject(manifest.engines) ? manifest.engines : undefined
    }
  } catch {
    return undefined
  }
}
