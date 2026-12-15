import { parseArgs } from 'node:util'

import type { PresetName, RuleSeverity } from './presets.js'
import { isPresetName } from './presets.js'
import type { CatalogRule } from './rule-catalog.js'
import { getRuleCatalog, getRuleDetails } from './rule-catalog.js'
import { getRuleSuggestion } from './utils/get-rule-suggestion.js'
import { parseRuleCategory } from './utils/parse-rule-category.js'

const RULES_USAGE = [
  'astro-doctor rules [list] [--preset <name>] [--category <name>]... [--json]',
  'astro-doctor rules explain <rule-id> [--preset <name>] [--json]'
].join('\n')

const SEVERITY_LABELS: Record<RuleSeverity, string> = {
  error: 'error',
  warn: 'warning',
  off: 'off'
}

const listRules = (catalog: CatalogRule[], preset: PresetName | undefined, json: boolean): void => {
  const listed = preset === undefined ? catalog : catalog.filter(rule => rule.severity !== 'off')

  if (json) {
    console.log(JSON.stringify({ preset: preset ?? null, rules: listed }))

    return
  }

  const groupedRules = Map.groupBy(listed, rule => rule.category)
  const heading = preset === undefined ? 'all rules, recommended severities' : `${preset} preset`

  console.log(`\nAstro Doctor rules (${heading})\n`)

  for (const [category, categoryRules] of groupedRules) {
    console.log(`  ${category}`)

    for (const rule of categoryRules) {
      const severity = SEVERITY_LABELS[rule.severity].padEnd(SEVERITY_LABELS.warn.length)

      console.log(`    ${severity}  ${rule.ruleId}`)
    }

    console.log('')
  }

  console.log('Run: astro-doctor rules explain <rule-id>\n')
}

const explainRule = (rule: CatalogRule, preset: PresetName | undefined, json: boolean): void => {
  const details = getRuleDetails(rule.ruleId.replace(/^astro-doctor\//u, ''))

  if (json) {
    console.log(JSON.stringify({ preset: preset ?? null, ...rule, ...details }))

    return
  }

  console.log(`\n${rule.ruleId}\n${'─'.repeat(rule.ruleId.length)}`)
  console.log(`Category: ${rule.category}  |  ${preset ?? 'Default'} severity: ${SEVERITY_LABELS[rule.severity]}\n`)

  if (rule.description !== details?.why) console.log(`${rule.description}\n`)

  if (details) {
    console.log(`Why this matters:\n  ${details.why}\n`)
    console.log(`Bad:\n  ${details.bad.replaceAll('\n', '\n  ')}\n`)
    console.log(`Good:\n  ${details.good.replaceAll('\n', '\n  ')}\n`)
  }

  const docs = details?.docs ?? rule.docs

  if (docs) console.log(`Docs: ${docs}\n`)
}

export const runRulesExplain = (args: string[]): void => {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        preset: { type: 'string' },
        category: { type: 'string', multiple: true },
        json: { type: 'boolean', default: false },
        'no-telemetry': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })

    if (values.help) {
      console.log(RULES_USAGE)

      return
    }

    const { preset, json } = values

    if (preset !== undefined && !isPresetName(preset)) {
      throw new Error(`Unknown preset "${preset}". Choose recommended, strict, ci, or all.`)
    }

    const catalog = getRuleCatalog(preset ?? 'recommended')
    const [command = 'list', ...parameters] = positionals

    if (command === 'list') {
      if (parameters.length > 0) throw new Error(RULES_USAGE)

      const categories = values.category?.map(parseRuleCategory)
      const filtered = categories ? catalog.filter(entry => categories.includes(entry.category)) : catalog

      listRules(filtered, preset, json)

      return
    }

    if (values.category) throw new Error('--category is only supported by astro-doctor rules list.')

    const [ruleId, ...extraArguments] = command === 'explain' ? parameters : positionals

    if (!ruleId || extraArguments.length > 0) throw new Error(RULES_USAGE)

    const rule = catalog.find(entry => entry.ruleId === ruleId || entry.ruleId === `astro-doctor/${ruleId}`)

    if (!rule) {
      throw new Error(
        `Unknown rule "${ruleId}".${getRuleSuggestion(ruleId)}\nRun astro-doctor rules to list available checks.`
      )
    }

    explainRule(rule, preset, json)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
