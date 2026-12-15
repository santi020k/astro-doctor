import { resolve } from 'node:path'

import { loadConfig } from './config.js'
import { WHY_NEARBY_LINES } from './constants.js'
import { getPresetRules } from './presets.js'
import { getRuleDetails, getRuleMetadata } from './rule-catalog.js'
import { scan } from './scanner/index.js'
import type { Diagnostic } from './types.js'

const parseLocation = (location: string): { filePath: string; line: number } | null => {
  const match = /^(.+):(\d+)$/u.exec(location)

  if (!match) return null

  const filePath = match[1]
  const lineStr = match[2]

  return !filePath || !lineStr ? null : { filePath, line: Number.parseInt(lineStr, 10) }
}

const reportNoIssues = (filePath: string, line: number, allDiagnostics: readonly Diagnostic[]): void => {
  console.log(`\nNo Astro Doctor issues found at ${filePath}:${line}.\n`)

  if (allDiagnostics.length === 0) return

  console.log(`There are ${allDiagnostics.length} issue(s) in this file at other locations:\n`)

  for (const diagnostic of allDiagnostics) {
    const short = diagnostic.ruleId.replace('astro-doctor/', '')

    console.log(`  ${diagnostic.line}:${diagnostic.column}  ${diagnostic.severity}  ${diagnostic.message}  (${short})`)
  }

  console.log('')
}

const reportFindings = (relevant: readonly Diagnostic[], filePath: string, line: number, qualifier: string): void => {
  console.log(`\nAstro Doctor findings at ${filePath}:${line}${qualifier}:\n`)

  for (const diagnostic of relevant) {
    const short = diagnostic.ruleId.replace('astro-doctor/', '')
    const explanation = getRuleDetails(short)

    console.log(
      `  ${diagnostic.line}:${diagnostic.column}  [${diagnostic.severity}]  ${diagnostic.message}  (${short})\n`
    )

    if (explanation) {
      console.log(`  Why this matters:\n  ${explanation.why}\n`)

      console.log(`  How to fix:\n  ${explanation.good.replaceAll('\n', '\n  ')}\n`)
    }

    const { docs } = getRuleMetadata(diagnostic.ruleId)

    if (docs) console.log(`  Docs: ${docs}\n`)
  }
}

export const runWhy = async (location: string, cwd = process.cwd()): Promise<void> => {
  const parsed = parseLocation(location)

  if (!parsed) {
    console.error('\nUsage: astro-doctor why <file>:<line>\nExample: astro-doctor why src/pages/index.astro:42\n')

    process.exitCode = 1

    return
  }

  const absolutePath = resolve(cwd, parsed.filePath)
  const config = await loadConfig(cwd)

  const rules = {
    ...getPresetRules(config?.preset ?? 'recommended'),
    ...config?.rules
  }

  const result = await scan({
    directory: cwd,
    files: [absolutePath],
    rules,
    overrides: config?.overrides
  })

  const diagnostics = result.diagnostics.filter(diagnostic => diagnostic.filePath === absolutePath)
  const atLine = diagnostics.filter(diagnostic => diagnostic.line === parsed.line)
  const nearLine = diagnostics.filter(diagnostic => Math.abs(diagnostic.line - parsed.line) <= WHY_NEARBY_LINES)

  if (nearLine.length === 0) {
    reportNoIssues(parsed.filePath, parsed.line, diagnostics)

    return
  }

  const relevant = atLine.length > 0 ? atLine : nearLine
  const qualifier = atLine.length === 0 ? ` (within ${WHY_NEARBY_LINES} lines of :${parsed.line})` : ''

  reportFindings(relevant, parsed.filePath, parsed.line, qualifier)
}
