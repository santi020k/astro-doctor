import { ESLint } from 'eslint'
import astroPlugin from 'eslint-plugin-astro'
import { describe, expect, test } from 'vitest'

import astroDoctorPlugin, {
  ASTRO_ESLINT_PLUGINS,
  disableDuplicateAstroDoctorRules,
  getAstroEcosystemRuleCount,
  getAstroEcosystemRuleDocs,
  getAstroEcosystemRules,
  getAstroRuleCategory,
  getAstroRuleDescription,
  getAstroRuleDocUrl
} from '../src/index.js'

describe('Astro Doctor configs', () => {
  test.each([
    'no-browser-globals-in-frontmatter',
    'no-collection-refetch',
    'no-duplicate-navigation-listeners',
    'no-fetch-waterfall',
    'no-hydration-in-loop',
    'no-non-serializable-island-props',
    'no-prerender-mismatch'
  ])('registers %s across the plugin presets', name => {
    const ruleId = `astro-doctor/${name}`

    expect(astroDoctorPlugin.rules[name]?.meta.docs.recommended).toBe(true)
    expect(astroDoctorPlugin.configs.recommended?.rules?.[ruleId]).toBe('warn')
    expect(astroDoctorPlugin.configs.strict?.rules?.[ruleId]).toBe('error')
    expect(astroDoctorPlugin.configs.all?.rules?.[ruleId]).toBe('error')
  })

  test('recommended composes proprietary and official Astro rules', () => {
    const rules = astroDoctorPlugin.configs.recommended?.rules

    expect(rules?.['astro-doctor/no-astro-component-hydration']).toBe('warn')
    expect(rules?.['astro-doctor/no-client-load-overuse']).toBe('warn')
    expect(rules?.['astro-doctor/no-conflicting-image-priority']).toBe('warn')
    expect(rules?.['astro/missing-client-only-directive-value']).toBe('error')
  })

  test('strict adds official Astro rules and disables duplicate diagnostics', () => {
    const rules = astroDoctorPlugin.configs.strict?.rules

    expect(rules?.['astro-doctor/no-astro-component-hydration']).toBe('error')
    expect(rules?.['astro-doctor/no-conflicting-image-priority']).toBe('error')
    expect(rules?.['astro/no-set-html-directive']).toBe('error')
    expect(rules?.['astro-doctor/no-missing-alt']).toBe('error')
    expect(rules?.['astro-doctor/no-set-html']).toBe('off')
  })

  test('all lists every supported upstream rule and only activates available rules', () => {
    const rules = astroDoctorPlugin.configs.all?.rules ?? {}
    const upstreamRules = Object.entries(astroPlugin.rules).filter(
      ([ruleName, rule]) => ruleName !== 'valid-compile' && !rule.meta?.deprecated
    )
    const availableRules = new Set(astroPlugin.configs['flat/all'].flatMap(config => Object.keys(config.rules ?? {})))

    expect(getAstroEcosystemRuleCount()).toBe(upstreamRules.length)
    for (const [name] of upstreamRules) {
      const ruleId = `astro/${name}`
      expect(rules[ruleId]).toBe(availableRules.has(ruleId) ? 'error' : 'off')
    }
    expect(rules['astro/no-omitted-end-tags']).toBeUndefined()
    expect(rules['astro/valid-compile']).toBeUndefined()
  })

  test('all keeps a clean file clean and checks alt and lang exactly once', async () => {
    const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: [astroDoctorPlugin.configs.all] })
    const [clean] = await eslint.lintText('<p>Hello</p>', { filePath: 'clean.astro' })
    const [missing] = await eslint.lintText('<html><body><img src="/hero.png" /></body></html>', {
      filePath: 'missing.astro'
    })
    const issues = missing?.messages ?? []
    expect(clean?.messages).toEqual([])
    expect(issues.every(issue => issue.line > 0)).toBe(true)
    expect(
      issues.filter(issue => ['astro-doctor/no-missing-alt', 'astro/jsx-a11y/alt-text'].includes(issue.ruleId ?? ''))
    ).toHaveLength(1)
    expect(
      issues.filter(issue =>
        ['astro-doctor/no-missing-lang', 'astro/jsx-a11y/html-has-lang'].includes(issue.ruleId ?? '')
      )
    ).toHaveLength(1)
  })

  test('an available upstream provider takes over native accessibility checks', () => {
    expect(
      disableDuplicateAstroDoctorRules({
        'astro-doctor/no-missing-alt': 'error',
        'astro-doctor/no-missing-lang': 'error',
        'astro/jsx-a11y/alt-text': 'error',
        'astro/jsx-a11y/html-has-lang': 'error'
      })
    ).toMatchObject({
      'astro-doctor/no-missing-alt': 'off',
      'astro-doctor/no-missing-lang': 'off'
    })
  })

  test('proprietary accessibility rules execute without consumer-installed dependencies', async () => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: [astroDoctorPlugin.configs.strict],
      ignore: false
    })
    const results = await eslint.lintText('---\n---\n<img src="/hero.png">', { filePath: 'index.astro' })

    expect(results[0]?.messages).toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/no-missing-alt' })])
    )
  })

  test('recommended parses TypeScript frontmatter and reports its findings', async () => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: [astroDoctorPlugin.configs.recommended]
    })
    const results = await eslint.lintText(
      '---\nconst token: string = process.env.SECRET\n---\n<img src="/hero.png" />',
      { filePath: 'index.astro' }
    )

    expect(results[0]?.fatalErrorCount).toBe(0)
    expect(results[0]?.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: 'astro-doctor/no-process-env' }),
        expect.objectContaining({ ruleId: 'astro-doctor/no-missing-alt' })
      ])
    )
  })

  test('exposes normalized upstream rule metadata', () => {
    const recommendedRules = getAstroEcosystemRules('ci')
    const deduplicatedRules = disableDuplicateAstroDoctorRules({
      'astro-doctor/no-missing-alt': 'error',
      'astro/jsx-a11y/alt-text': 'off'
    })
    const docs = getAstroEcosystemRuleDocs()

    expect(recommendedRules['astro/missing-client-only-directive-value']).toBe('error')
    expect(deduplicatedRules['astro-doctor/no-missing-alt']).toBe('error')
    expect(ASTRO_ESLINT_PLUGINS.astro?.rules?.['missing-client-only-directive-value']).toBeDefined()
    expect(getAstroRuleCategory('not-astro/example')).toBeUndefined()
    expect(getAstroRuleCategory('astro/jsx-a11y/alt-text')).toBe('accessibility')
    expect(getAstroRuleCategory('astro/no-set-html-directive')).toBe('security')
    expect(getAstroRuleCategory('astro/no-conflict-set-directives')).toBe('best-practices')
    expect(getAstroRuleDocUrl('not-astro/example')).toBeUndefined()
    expect(getAstroRuleDocUrl('astro/no-conflict-set-directives')).toContain('eslint-plugin-astro')
    expect(getAstroRuleDescription('not-astro/example')).toBeUndefined()
    expect(getAstroRuleDescription('astro/no-conflict-set-directives')).toBeTypeOf('string')
    expect(docs['astro/no-conflict-set-directives']).toContain('best practices')
    expect(docs['astro/valid-compile']).toBeUndefined()
  })
})
