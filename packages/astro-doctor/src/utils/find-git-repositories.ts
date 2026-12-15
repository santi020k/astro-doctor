import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const findGitRepositories = (parent: string): string[] => {
  const candidates = existsSync(join(parent, '.git'))
    ? [parent]
    : readdirSync(parent, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules')
        .map(entry => join(parent, entry.name))
        .sort()
  const roots = new Map<string, string>()
  for (const directory of candidates) {
    const marker = join(directory, '.git')
    const stats = lstatSync(marker, { throwIfNoEntry: false })
    if (stats?.isDirectory()) roots.set(realpathSync(marker), directory)
    if (!stats?.isFile()) continue
    const pointer = /^gitdir:\s*(.+)$/u.exec(readFileSync(marker, 'utf8').trim())?.[1]
    if (!pointer) continue
    const gitDir = resolve(directory, pointer)
    const common = join(gitDir, 'commondir')
    const root = existsSync(common) ? resolve(gitDir, readFileSync(common, 'utf8').trim()) : gitDir
    const key = existsSync(root) ? realpathSync(root) : root
    if (!roots.has(key)) roots.set(key, directory)
  }
  return [...roots.values()].sort()
}
