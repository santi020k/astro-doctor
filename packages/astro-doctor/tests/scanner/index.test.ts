import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { DEFAULT_CACHE_DIRECTORY_NAME } from '../../src/constants.js'
import { getPresetRules } from '../../src/presets.js'
import { scan } from '../../src/scanner/index.js'

describe('scan', () => {
  let testDirectory: string

  beforeEach(() => {
    testDirectory = join(tmpdir(), `astro-doctor-scan-test-${Date.now()}`)
    mkdirSync(testDirectory, { recursive: true })
  })

  afterEach(() => {
    rmSync(testDirectory, { recursive: true, force: true })
  })

  test('respects ignores and default exclusions when the caller selects changed files', async () => {
    for (const folder of ['dist', 'src', 'src/legacy', '.hidden'])
      mkdirSync(join(testDirectory, folder), { recursive: true })
    const files = ['dist/output.astro', 'src/legacy/frozen.astro', '.hidden/copy.astro', 'src/café.astro']
    for (const file of files) writeFileSync(join(testDirectory, file), '<img src="/hero.png" />')
    const options = { directory: testDirectory, ignore: ['src/legacy/**'] }
    const full = await scan(options)
    const selected = await scan({ ...options, files: files.map(file => join(testDirectory, file)) })
    expect(selected.astroFileCount).toBe(1)
    expect(selected.diagnostics).toEqual(full.diagnostics)
    expect(new Set(selected.diagnostics.map(diagnostic => diagnostic.filePath))).toEqual(
      new Set([join(testDirectory, 'src/café.astro')])
    )
  })

  test('limits library scans to template rules', async () => {
    writeFileSync(join(testDirectory, '.env.example'), 'PUBLIC_TOKEN=test')
    writeFileSync(join(testDirectory, 'index.astro'), '<img src="/hero.png" />')
    const result = await scan({ directory: testDirectory, templateOnly: true })
    expect(result.diagnostics.map(diagnostic => diagnostic.ruleId).sort()).toEqual([
      'astro-doctor/no-missing-alt',
      'astro-doctor/use-astro-image'
    ])
  })

  test('returns a ScanResult with zero diagnostics for an empty project', async () => {
    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual([])
    expect(scanResult.fileCount).toBe(0)
    expect(scanResult.errorCount).toBe(0)
    expect(scanResult.warningCount).toBe(0)
    expect(scanResult.score).toBe(100)
    expect(scanResult.scoreLabel).toBe('S')
  })

  test('returns a ScanResult with zero diagnostics for a clean Astro file', async () => {
    writeFileSync(
      join(testDirectory, 'index.astro'),
      [
        '---',
        "import { Image } from 'astro:assets'",
        "import hero from '../assets/hero.png'",
        '---',
        '<Image src={hero} alt="Hero" />'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.fileCount).toBe(1)
    expect(scanResult.errorCount).toBe(0)
  })

  test('detects a raw <img> tag and returns a diagnostic', async () => {
    writeFileSync(join(testDirectory, 'index.astro'), '---\n---\n<img src="/hero.png" alt="hero" />')

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics.length).toBeGreaterThan(0)

    const useAstroImageDiagnostic = scanResult.diagnostics.find(
      diagnostic => diagnostic.ruleId === 'astro-doctor/use-astro-image'
    )
    expect(useAstroImageDiagnostic).toBeDefined()
  })

  test('detects client:load overuse when more than one per file is used', async () => {
    writeFileSync(
      join(testDirectory, 'index.astro'),
      [
        '---',
        "import Counter from './Counter.tsx'",
        "import Nav from './Nav.tsx'",
        '---',
        '<Counter client:load />',
        '<Nav client:load />'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })

    const overuseDiagnostic = scanResult.diagnostics.find(
      diagnostic => diagnostic.ruleId === 'astro-doctor/no-client-load-overuse'
    )
    expect(overuseDiagnostic).toBeDefined()
    expect(overuseDiagnostic?.severity).toBe('warning')
  })

  test('runs the official recommended Astro rules by default', async () => {
    writeFileSync(
      join(testDirectory, 'index.astro'),
      ['---', "import Counter from './Counter.tsx'", '---', '<Counter client:only />'].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro/missing-client-only-directive-value',
          category: 'best-practices'
        })
      ])
    )
  })

  test('keeps proprietary accessibility rules enabled in strict mode', async () => {
    writeFileSync(join(testDirectory, 'index.astro'), '---\n---\n<img src="/hero.png" />')

    const scanResult = await scan({
      directory: testDirectory,
      rules: getPresetRules('strict')
    })
    const missingAltRuleIds = scanResult.diagnostics
      .map(diagnostic => diagnostic.ruleId)
      .filter(ruleId => ruleId.includes('alt-text') || ruleId.includes('missing-alt'))

    expect(missingAltRuleIds).toEqual(['astro-doctor/no-missing-alt'])
  })

  test('detects missing alt on <img>', async () => {
    writeFileSync(join(testDirectory, 'index.astro'), '---\n---\n<img src="/hero.png" />')

    const scanResult = await scan({ directory: testDirectory })

    const altDiagnostic = scanResult.diagnostics.find(diagnostic => diagnostic.ruleId === 'astro-doctor/no-missing-alt')
    expect(altDiagnostic).toBeDefined()
    expect(altDiagnostic?.severity).toBe('error')
  })

  test('detects set:html usage', async () => {
    writeFileSync(
      join(testDirectory, 'index.astro'),
      ['---', "const content = '<p>Hello</p>'", '---', '<div set:html={content} />'].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })

    const setHtmlDiagnostic = scanResult.diagnostics.find(
      diagnostic => diagnostic.ruleId === 'astro-doctor/no-set-html'
    )
    expect(setHtmlDiagnostic).toBeDefined()
  })

  test('calculates counts and score from selected categories only', async () => {
    writeFileSync(join(testDirectory, 'index.astro'), '---\n---\n<img src="/hero.png" alt="Hero" />')

    const scanResult = await scan({
      directory: testDirectory,
      categories: ['security']
    })

    expect(scanResult.diagnostics).toEqual([])
    expect(scanResult.errorCount).toBe(0)
    expect(scanResult.warningCount).toBe(0)
    expect(scanResult.score).toBe(100)
    expect(scanResult.scoreLabel).toBe('S')
  })

  test('applies safe fixes and reports the remaining diagnostics', async () => {
    const astroFilePath = join(testDirectory, 'index.astro')

    writeFileSync(astroFilePath, '---\nconst title = process.env.SITE_TITLE\n---\n<h1>{title}</h1>')

    const scanResult = await scan({
      directory: testDirectory,
      fix: true
    })

    expect(readFileSync(astroFilePath, 'utf8')).toContain('import.meta.env.SITE_TITLE')
    expect(scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/no-process-env')).toBe(false)
  })

  test('applies safe fixes from official Astro rules', async () => {
    const astroFilePath = join(testDirectory, 'index.astro')

    writeFileSync(astroFilePath, '---\nconst message = "Hello"\n---\n<p set:text={message} />')

    const scanResult = await scan({
      directory: testDirectory,
      fix: true,
      rules: getPresetRules('strict')
    })

    expect(readFileSync(astroFilePath, 'utf8')).toContain('{message}</p>')
    expect(scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro/no-set-text-directive')).toBe(false)
  })

  test('applies glob-based rule overrides', async () => {
    mkdirSync(join(testDirectory, 'src', 'legacy'), { recursive: true })
    writeFileSync(join(testDirectory, 'src', 'legacy', 'index.astro'), '---\n---\n<img src="/hero.png" />')

    const scanResult = await scan({
      directory: testDirectory,
      overrides: [
        {
          files: ['src/legacy/**'],
          rules: {
            'astro-doctor/no-missing-alt': 'off',
            'astro/jsx-a11y/alt-text': 'off'
          }
        }
      ]
    })

    expect(
      scanResult.diagnostics.some(
        diagnostic =>
          diagnostic.ruleId === 'astro-doctor/no-missing-alt' || diagnostic.ruleId === 'astro/jsx-a11y/alt-text'
      )
    ).toBe(false)
  })

  test('reports phase timings and enables content caching', async () => {
    writeFileSync(join(testDirectory, 'index.astro'), '---\n---\n<p>Hello</p>')

    const scanResult = await scan({
      directory: testDirectory,
      cache: true
    })

    expect(scanResult.timings?.cacheEnabled).toBe(true)
    expect(typeof scanResult.timings?.discoveryMs).toBe('number')
    expect(typeof scanResult.timings?.auditMs).toBe('number')
    expect(typeof scanResult.timings?.lintMs).toBe('number')
    expect(typeof scanResult.timings?.totalMs).toBe('number')
  })

  test('preserves the content cache during uncached scans and fix previews', async () => {
    const page = join(testDirectory, 'index.astro')
    const cache = join(testDirectory, DEFAULT_CACHE_DIRECTORY_NAME)

    writeFileSync(page, '---\nconst title = process.env.TITLE\n---\n<h1>{title}</h1>')
    const cached = await scan({ directory: testDirectory, cache: true })
    const cachedContent = readFileSync(cache, 'utf8')
    const uncached = await scan({ directory: testDirectory })
    const preview = await scan({ directory: testDirectory, fixDryRun: true })

    expect(uncached.diagnostics).toEqual(cached.diagnostics)
    expect(preview.fixPreview?.changes).toHaveLength(1)
    expect(readFileSync(cache, 'utf8')).toBe(cachedContent)
  })

  test('accumulates diagnostics across multiple files', async () => {
    writeFileSync(join(testDirectory, 'page-a.astro'), '---\n---\n<img src="/a.png" />')
    writeFileSync(join(testDirectory, 'page-b.astro'), '---\n---\n<img src="/b.png" />')

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.fileCount).toBe(2)
    expect(scanResult.diagnostics.length).toBeGreaterThanOrEqual(2)
  })

  test('scans only provided changed files', async () => {
    writeFileSync(join(testDirectory, 'changed.astro'), '---\n---\n<div>Clean</div>')
    writeFileSync(join(testDirectory, 'unchanged.astro'), '---\n---\n<img src="/hero.png" />')

    const scanResult = await scan({
      directory: testDirectory,
      files: ['changed.astro']
    })

    expect(scanResult.fileCount).toBe(1)
    expect(scanResult.diagnostics).toEqual([])
  })

  test('ignores inline disable directives in audit mode', async () => {
    writeFileSync(
      join(testDirectory, 'index.astro'),
      ['---', '/* eslint-disable astro-doctor/use-astro-image */', '---', '<img src="/hero.png" alt="Hero" />'].join(
        '\n'
      )
    )

    const regularResult = await scan({ directory: testDirectory })
    const auditResult = await scan({
      directory: testDirectory,
      noRespectInlineDisables: true
    })

    expect(regularResult.diagnostics).toEqual([])
    expect(auditResult.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/use-astro-image' })])
    )
  })

  test('ignores foreign inline directives while reporting configured rules', async () => {
    writeFileSync(
      join(testDirectory, 'index.astro'),
      [
        '---',
        '/* eslint-disable better-tailwindcss/no-unknown-classes */',
        '---',
        '<img class="project-component" src="/hero.png" alt="Hero" />'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/use-astro-image' })])
    )
    expect(scanResult.diagnostics).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'better-tailwindcss/no-unknown-classes' })])
    )
  })

  test('exposes the file path on each diagnostic', async () => {
    writeFileSync(join(testDirectory, 'index.astro'), '---\n---\n<img src="/hero.png" />')

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics.every(diagnostic => Boolean(diagnostic.filePath))).toBe(true)
    expect(scanResult.diagnostics[0]?.filePath).toMatch(/index\.astro$/)
  })

  test('detects project package manager issues without Astro files', async () => {
    writeFileSync(
      join(testDirectory, 'package.json'),
      JSON.stringify({ name: 'test-project', packageManager: 'npm@10.0.0' })
    )

    const scanResult = await scan({
      directory: testDirectory,
      files: ['package.json'],
      rules: {
        'astro-doctor/prefer-pnpm': 'warn'
      }
    })

    const packageManagerDiagnostic = scanResult.diagnostics.find(
      diagnostic => diagnostic.ruleId === 'astro-doctor/prefer-pnpm'
    )

    expect(scanResult.fileCount).toBe(1)
    expect(packageManagerDiagnostic).toBeDefined()
  })

  test('detects unsafe Astro security config', async () => {
    writeFileSync(
      join(testDirectory, 'astro.config.mjs'),
      [
        "import { defineConfig } from 'astro/config'",
        'export default defineConfig({',
        "  output: 'server',",
        '  security: {',
        '    checkOrigin: false,',
        '    allowedDomains: [{}],',
        '  },',
        '})'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory, files: ['astro.config.mjs'] })
    const ruleIds = scanResult.diagnostics.map(diagnostic => diagnostic.ruleId)

    expect(ruleIds).toContain('astro-doctor/no-disabled-origin-check')
    expect(ruleIds).toContain('astro-doctor/no-open-allowed-domains')
  })

  test('detects public secret env names and missing env schema', async () => {
    mkdirSync(join(testDirectory, 'src'))
    writeFileSync(join(testDirectory, 'src/site.ts'), 'const url = import.meta.env.PUBLIC_API_URL')
    writeFileSync(
      join(testDirectory, '.env.example'),
      ['PUBLIC_API_URL=https://example.com', 'PUBLIC_API_KEY=replace-me'].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory, files: ['.env.example'] })
    const ruleIds = scanResult.diagnostics.map(diagnostic => diagnostic.ruleId)

    expect(ruleIds).toContain('astro-doctor/no-public-secret-env')
    expect(ruleIds).toContain('astro-doctor/prefer-env-schema')
  })

  test('applies the same severity to template and project findings for a shared rule', async () => {
    writeFileSync(join(testDirectory, '.env.example'), 'PUBLIC_TOKEN=replace-me')
    writeFileSync(join(testDirectory, 'index.astro'), '---\nconst token = import.meta.env.PUBLIC_TOKEN\n---\n')

    const ruleId = 'astro-doctor/no-public-secret-env'
    const strict = await scan({ directory: testDirectory, rules: getPresetRules('strict') })
    const disabled = await scan({ directory: testDirectory, rules: { [ruleId]: 'off' } })

    expect(strict.diagnostics.filter(diagnostic => diagnostic.ruleId === ruleId)).toMatchObject([
      { severity: 'error' },
      { severity: 'error' }
    ])
    expect(disabled.diagnostics.some(diagnostic => diagnostic.ruleId === ruleId)).toBe(false)
  })

  test('detects content collections without a content config', async () => {
    const contentDirectory = join(testDirectory, 'src/content/blog')

    mkdirSync(contentDirectory, { recursive: true })
    writeFileSync(join(contentDirectory, 'hello.md'), '# Hello')

    const scanResult = await scan({
      directory: testDirectory,
      files: ['src/content/blog/hello.md']
    })

    const contentConfigDiagnostic = scanResult.diagnostics.find(
      diagnostic => diagnostic.ruleId === 'astro-doctor/require-content-config'
    )

    expect(contentConfigDiagnostic).toBeDefined()
  })
})
