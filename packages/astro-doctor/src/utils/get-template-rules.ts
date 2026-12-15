import type { Linter } from 'eslint'

import { getRuleMetadata } from '../rule-catalog.js'
import type { ScanOptions } from '../types.js'

export const getTemplateRules = (rules: ScanOptions['rules']): Linter.RulesRecord => {
  const templateRules: Linter.RulesRecord = {}
  for (const [ruleId, setting] of Object.entries(rules ?? {})) {
    if (getRuleMetadata(ruleId).source === 'project') continue
    templateRules[ruleId] = typeof setting === 'string' ? setting : [setting[0], setting[1]]
  }
  return templateRules
}
