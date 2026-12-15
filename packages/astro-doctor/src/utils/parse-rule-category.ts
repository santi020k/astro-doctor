import type { RuleCategory } from '@santi020k/eslint-plugin-astro-doctor'

import { VALID_CATEGORIES } from '../constants.js'

export const parseRuleCategory = (value: string): RuleCategory => {
  const category = VALID_CATEGORIES.find(candidate => candidate === value)

  if (category === undefined) {
    throw new Error(`Unknown category "${value}". Valid values: ${VALID_CATEGORIES.join(', ')}.`)
  }

  return category
}
