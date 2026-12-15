import type { RuleSetting } from '../types.js'

export const getRuleSeverity = (setting: RuleSetting | undefined) =>
  typeof setting === 'string' ? setting : setting?.[0]
