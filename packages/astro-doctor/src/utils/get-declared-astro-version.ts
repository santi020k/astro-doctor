import { getDeclaredDependencyVersion } from './get-declared-dependency-version.js'
import type { PackageManifest } from './read-package-manifest.js'

export const getDeclaredAstroVersion = (
  rootDirectory: string,
  manifest: PackageManifest | undefined
): string | undefined => getDeclaredDependencyVersion('astro', rootDirectory, manifest)
