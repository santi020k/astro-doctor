import { matchesGlob, relative } from 'node:path'

import { readStaticDoctorConfig } from '../config.js'
import type { Diagnostic } from '../types.js'
import { getRuleSeverity } from './get-rule-severity.js'

export const getConfiguredException = (root: string, directory: string) => {
  const sources = [...new Set([root, directory])].map(readStaticDoctorConfig)

  return ({ filePath, ruleId }: Diagnostic): string | undefined => {
    if (sources.includes(null)) return undefined

    let configuredOff: string | undefined
    for (const source of sources) {
      const severity = getRuleSeverity(source?.config.rules?.[ruleId])
      if (severity) configuredOff = severity === 'off' ? source?.filePath : undefined
    }

    if (!filePath.endsWith('.astro')) return configuredOff
    const path = relative(directory, filePath).replaceAll('\\', '/')
    for (const source of sources) {
      for (const override of source?.config.overrides ?? []) {
        const severity = getRuleSeverity(override.rules[ruleId])
        if (!severity || !override.files.some(pattern => matchesGlob(path, pattern))) continue
        configuredOff = severity === 'off' ? source?.filePath : undefined
      }
    }
    return configuredOff
  }
}
