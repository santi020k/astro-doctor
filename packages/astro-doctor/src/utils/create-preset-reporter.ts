import { getAstroEcosystemRules, type RuleCategory } from '@santi020k/eslint-plugin-astro-doctor'

import type { PresetName } from '../presets.js'

interface ReportingOptions {
  readonly noLint: boolean
  readonly quiet: boolean
  readonly categories: readonly RuleCategory[]
}

export const createPresetReporter = (
  { noLint, quiet, categories }: ReportingOptions,
  report: (message: string) => void
) => {
  let reported = false

  return (preset: PresetName): void => {
    if (reported || preset !== 'all' || noLint || quiet) return
    if (categories.length && !categories.includes('accessibility')) return

    const unavailable = Object.entries(getAstroEcosystemRules(preset)).filter(
      ([ruleId, severity]) => ruleId.startsWith('astro/jsx-a11y/') && severity === 'off'
    )
    if (!unavailable.length) return

    reported = true
    report(
      `Astro Doctor skipped ${unavailable.length} optional accessibility checks. ` +
        'Install eslint-plugin-jsx-a11y or eslint-plugin-jsx-a11y-x where you run Astro Doctor to enable them.'
    )
  }
}
