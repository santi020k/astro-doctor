import { readFileSync } from 'node:fs'

import type { ESLint } from 'eslint'

export const lintUncachedFiles = async (eslint: ESLint, files: readonly string[]): Promise<ESLint.LintResult[]> => {
  const results = await Array.fromAsync(files, filePath =>
    eslint.lintText(readFileSync(filePath, 'utf8'), { filePath })
  )

  return results.flat()
}
