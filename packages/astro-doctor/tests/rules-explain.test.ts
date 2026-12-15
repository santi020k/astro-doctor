import { getAstroEcosystemRules, rules } from '@santi020k/eslint-plugin-astro-doctor'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { runCli } from '../src/cli.js'
import type { PresetName } from '../src/presets.js'
import { getPresetRules } from '../src/presets.js'
import { PROJECT_RULES } from '../src/project-rules.js'
import { getRuleCatalog, getRuleDetails } from '../src/rule-catalog.js'

const runRules = async (...args: string[]): Promise<string> => {
  const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

  await runCli(['rules', ...args, '--no-telemetry'])

  return consoleLog.mock.calls.flat().join('\n')
}

const nativeRuleIds = new Set([
  ...Object.keys(rules).map(ruleName => `astro-doctor/${ruleName}`),
  ...PROJECT_RULES.map(projectRule => projectRule.ruleId)
])
const upstreamAltSeverity = getAstroEcosystemRules('all')['astro/jsx-a11y/alt-text']

describe('rules command', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  test('lists every supported rule exactly once with the recommended severity by default', async () => {
    const result: unknown = JSON.parse(await runRules('--json'))
    const recommended = getPresetRules('recommended')
    const ruleIds = [...nativeRuleIds, ...Object.keys(getAstroEcosystemRules('all'))].sort()

    expect(result).toMatchObject({
      preset: null,
      rules: ruleIds.map(ruleId => ({ ruleId, severity: recommended[ruleId] ?? 'off' }))
    })
    for (const ruleIndex of ruleIds.keys()) {
      expect(result).toHaveProperty(`rules.${ruleIndex}.category`, expect.any(String))
      expect(result).toHaveProperty(`rules.${ruleIndex}.description`, expect.stringMatching(/\S/u))
      expect(result).toHaveProperty(`rules.${ruleIndex}.docs`, expect.stringMatching(/^https:\/\//u))
    }
    expect(result).toHaveProperty(
      'rules',
      expect.arrayContaining([
        expect.objectContaining({ ruleId: 'astro-doctor/no-public-secret-env', source: 'both' }),
        expect.objectContaining({ ruleId: 'astro-doctor/prefer-pnpm', source: 'project', severity: 'off' }),
        expect.objectContaining({ ruleId: 'astro-doctor/no-blocking-script', source: 'template', severity: 'warn' }),
        expect.objectContaining({ ruleId: 'astro/jsx-a11y/alt-text', source: 'astro', category: 'accessibility' })
      ])
    )
  })

  test.each<PresetName>(['recommended', 'strict', 'ci', 'all'])('lists exactly the active %s rules', async preset => {
    const result: unknown = JSON.parse(await runRules('list', '--json', '--preset', preset))
    const presetRules = getPresetRules(preset)

    expect(result).toMatchObject({
      preset,
      rules: Object.keys(presetRules)
        .filter(ruleId => presetRules[ruleId] !== 'off')
        .sort()
        .map(ruleId => ({ ruleId, severity: presetRules[ruleId] }))
    })
  })

  test('shows the full catalog in the default terminal output', async () => {
    const output = await runRules()

    expect(output).toContain('astro-doctor/prefer-env-schema')
    expect(output).toContain('astro/jsx-a11y/alt-text')
    expect(output).toContain('astro-doctor rules explain')
  })

  test('filters terminal output after deduplicating overlapping checks', async () => {
    const output = await runRules('--preset=all')

    expect(output.includes('astro/jsx-a11y/alt-text')).toBe(upstreamAltSeverity === 'error')
    expect(output.includes('astro-doctor/no-missing-alt')).toBe(upstreamAltSeverity === 'off')
    expect(output).not.toContain('astro-doctor/prefer-pnpm')
  })

  test('filters the full catalog by category without dropping disabled rules', async () => {
    const output = await runRules('--category=best-practices')

    expect(output).toContain('astro-doctor/prefer-pnpm')
    expect(output).not.toContain('astro-doctor/no-blocking-script')
    expect(output).not.toContain('astro/jsx-a11y/alt-text')
  })

  test('combines repeated categories with an explicit preset in JSON', async () => {
    const result: unknown = JSON.parse(
      await runRules(
        'list',
        '--preset=all',
        '--category',
        'accessibility',
        '--category=security',
        '--category=security',
        '--json'
      )
    )

    expect(result).toEqual({
      preset: 'all',
      rules: getRuleCatalog('all').filter(
        rule => rule.severity !== 'off' && (rule.category === 'accessibility' || rule.category === 'security')
      )
    })
  })

  test('suggests the closest matching rule when an explanation is misspelled', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    expect(await runRules('explain', 'no-blocking-scripts')).toBe('')
    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('Did you mean "astro-doctor/no-blocking-script"?')
    )
  })

  test('includes explanations and examples for all native rules', () => {
    for (const ruleId of nativeRuleIds) {
      const details = getRuleDetails(ruleId.slice('astro-doctor/'.length))

      expect(details?.why).toMatch(/\S/u)
      expect(details?.bad).toMatch(/\S/u)
      expect(details?.good).toMatch(/\S/u)
    }
  })

  test('explains the correct default severity and bundling for a short rule name', async () => {
    const output = await runRules('no-blocking-script')

    expect(output).toContain('astro-doctor/no-blocking-script')
    expect(output).toContain('Default severity: warning')
    expect(output).toContain('is:inline')
    expect(output).toContain('local')
  })

  test('explains a project audit with examples in JSON', async () => {
    const result: unknown = JSON.parse(await runRules('explain', 'astro-doctor/no-disabled-origin-check', '--json'))

    expect(result).toMatchObject({
      ruleId: 'astro-doctor/no-disabled-origin-check',
      category: 'security',
      severity: 'warn'
    })
    expect(result).toHaveProperty('bad', expect.stringContaining('checkOrigin: false'))
    expect(result).toHaveProperty('good', expect.stringContaining('checkOrigin: true'))
  })

  test('explains a nested upstream rule with its own metadata and preset severity', async () => {
    const output = await runRules('explain', 'astro/jsx-a11y/alt-text', '--preset', 'all')

    expect(output).toContain('astro/jsx-a11y/alt-text')
    expect(output).toContain('accessibility')
    expect(output).toContain(`all severity: ${upstreamAltSeverity}`)
    expect(output).toContain('https://')
  })

  test('reports an overlapping native rule as off only when an upstream check is available', async () => {
    const result: unknown = JSON.parse(await runRules('explain', 'no-missing-alt', '--preset=all', '--json'))

    expect(result).toMatchObject({
      ruleId: 'astro-doctor/no-missing-alt',
      severity: upstreamAltSeverity === 'error' ? 'off' : 'error',
      preset: 'all'
    })
  })

  test('points developers to the Astro 7 upgrade guide and migration examples', async () => {
    const result: unknown = JSON.parse(await runRules('explain', 'no-legacy-astro-7-markdown', '--json'))

    expect(result).toMatchObject({ docs: 'https://docs.astro.build/en/guides/upgrade-to/v7/' })
    expect(result).toHaveProperty('good', expect.stringContaining('processor: unified('))
  })

  test('shows the supported command options in help', async () => {
    const output = await runRules('--help')

    expect(output).toContain('rules explain <rule-id>')
    expect(output).toContain('--preset')
    expect(output).toContain('--category')
    expect(output).toContain('--json')
  })

  test.each([
    ['list --invalid'],
    ['list --preset'],
    ['--preset unknown'],
    ['list --category'],
    ['list --category unknown'],
    ['explain no-missing-lang --category accessibility'],
    ['no-missing-lang --category accessibility'],
    ['list unexpected'],
    ['explain'],
    ['explain no-missing-lang extra'],
    ['explain astro/valid-compile'],
    ['explain __proto__'],
    ['explain astro-doctor/unknown']
  ])('rejects invalid arguments without polluting standard output for %s', async command => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    const output = await runRules(...command.split(' '), '--json')

    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalled()
    expect(output).toBe('')
  })
})
