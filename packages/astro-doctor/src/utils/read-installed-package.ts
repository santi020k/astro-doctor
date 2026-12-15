import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { type PackageManifest, readPackageManifest } from './read-package-manifest.js'

export const readInstalledPackage = (directory: string, packageName: string): PackageManifest | undefined => {
  if (!/^(?:@[\w~-][\w.~-]*\/)?[\w~-][\w.~-]*$/u.test(packageName)) return undefined

  let current = resolve(directory)

  for (;;) {
    const manifestPath = join(current, 'node_modules', packageName, 'package.json')

    if (existsSync(manifestPath)) return readPackageManifest(manifestPath)

    const parent = dirname(current)

    if (current === parent) return undefined

    current = parent
  }
}
