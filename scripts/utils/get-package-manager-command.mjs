import { extname } from 'node:path'

const NODE_ENTRY_EXTENSIONS = new Set(['.cjs', '.js', '.mjs'])

export const getPackageManagerCommand = (packageManagerExecutable, packageManagerArguments) => (
  NODE_ENTRY_EXTENSIONS.has(extname(packageManagerExecutable).toLowerCase())
    ? [process.execPath, [packageManagerExecutable, ...packageManagerArguments]]
    : [packageManagerExecutable, packageManagerArguments]
)
