import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import { globSync } from 'glob'

import { readPnpmWorkspacePatterns } from './read-pnpm-workspace-patterns.js'

const matchesWorkspacePattern = (workspaceDirectory: string, projectDirectory: string, pattern: string): boolean =>
  globSync(pattern, { cwd: workspaceDirectory, absolute: true }).some(
    matchedPath => resolve(matchedPath) === resolve(projectDirectory)
  )

const isPnpmWorkspaceProject = (workspaceDirectory: string, projectDirectory: string): boolean => {
  if (resolve(workspaceDirectory) === resolve(projectDirectory)) return true

  const patterns = readPnpmWorkspacePatterns(workspaceDirectory)
  const includedPatterns = patterns.filter(pattern => !pattern.startsWith('!'))

  const excludedPatterns = patterns.filter(pattern => pattern.startsWith('!')).map(pattern => pattern.slice(1))

  const isIncluded = includedPatterns.some(pattern =>
    matchesWorkspacePattern(workspaceDirectory, projectDirectory, pattern)
  )

  const isExcluded = excludedPatterns.some(pattern =>
    matchesWorkspacePattern(workspaceDirectory, projectDirectory, pattern)
  )

  return isIncluded && !isExcluded
}

export const findPnpmWorkspaceDirectory = (projectDirectory: string): string | undefined => {
  let currentDirectory = resolve(projectDirectory)
  let parentDirectory = dirname(currentDirectory)

  while (currentDirectory !== parentDirectory) {
    if (
      existsSync(resolve(currentDirectory, 'pnpm-workspace.yaml')) &&
      isPnpmWorkspaceProject(currentDirectory, projectDirectory)
    ) {
      return currentDirectory
    }

    currentDirectory = parentDirectory

    parentDirectory = dirname(currentDirectory)
  }

  return existsSync(resolve(currentDirectory, 'pnpm-workspace.yaml')) &&
    isPnpmWorkspaceProject(currentDirectory, projectDirectory)
    ? currentDirectory
    : undefined
}
