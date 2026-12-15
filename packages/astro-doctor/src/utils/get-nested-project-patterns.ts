import { relative } from 'node:path'

import { escape as escapeGlob } from 'glob'

import { isFileInDirectory } from './is-file-in-directory.js'

export const getNestedProjectPatterns = (directory: string, directories: readonly string[]): string[] =>
  directories
    .filter(candidate => candidate !== directory && isFileInDirectory(candidate, directory))
    .map(candidate => `${escapeGlob(relative(directory, candidate).replaceAll('\\', '/'))}/**`)
