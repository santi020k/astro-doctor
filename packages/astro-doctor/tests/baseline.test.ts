import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import {
  createPersistentBaseline,
  filterIntroducedDiagnostics,
  filterPersistentBaselineDiagnostics,
  prunePersistentBaseline,
  readPersistentBaseline,
  scanBaseline,
  writePersistentBaseline
} from '../src/baseline.js'
import { resolveBaseRevision } from '../src/git.js'
import { scan } from '../src/scanner/index.js'

const ARCHIVE_REGRESSION_FILE_SIZE_BYTES = 2 * 1024 * 1024

const migrationManifest = (astro: string) => JSON.stringify({ dependencies: { astro, '@astrojs/db': '^0.1.0' } })

describe('baseline comparison', () => {
  let testDirectory: string

  beforeEach(() => {
    testDirectory = join(tmpdir(), `astro-doctor-baseline-test-${Date.now()}`)
    mkdirSync(testDirectory, { recursive: true })
    execFileSync('git', ['init'], { cwd: testDirectory })
    execFileSync('git', ['config', 'user.email', 'astro-doctor@example.com'], {
      cwd: testDirectory
    })
    execFileSync('git', ['config', 'user.name', 'Astro Doctor'], {
      cwd: testDirectory
    })
  })

  afterEach(() => {
    rmSync(testDirectory, { recursive: true, force: true })
  })

  test('reports only diagnostics introduced after the base revision', async () => {
    const astroFilePath = join(testDirectory, 'index.astro')

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" alt="Hero" />')
    execFileSync('git', ['add', 'index.astro'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'baseline'], { cwd: testDirectory })

    const baseRevision = resolveBaseRevision(testDirectory, 'HEAD')

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" />')

    const currentResult = await scan({
      directory: testDirectory,
      files: [astroFilePath]
    })
    const baseline = await scanBaseline({
      repositoryDirectory: testDirectory,
      projectDirectory: testDirectory,
      files: [astroFilePath],
      baseRevision,
      scanOptions: {}
    })
    const introducedResult = filterIntroducedDiagnostics(
      currentResult,
      baseline.result,
      testDirectory,
      baseline.rootDirectory
    )

    expect(introducedResult.diagnostics).toHaveLength(1)
    expect(introducedResult.diagnostics[0]?.ruleId).toBe('astro-doctor/no-missing-alt')
  })

  test('preserves unchanged project context when scanning a changed-file baseline', async () => {
    const layoutFilePath = join(testDirectory, 'layout.astro')
    const componentFilePath = join(testDirectory, 'component.astro')
    const lifecycleRules: Record<string, 'warn'> = {
      'astro-doctor/require-client-router-script-lifecycle': 'warn'
    }

    writeFileSync(layoutFilePath, "---\nimport { ClientRouter } from 'astro:transitions'\n---\n<ClientRouter />")
    writeFileSync(componentFilePath, "<script>document.addEventListener('DOMContentLoaded', () => {})</script>")
    execFileSync('git', ['add', '.'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'baseline'], { cwd: testDirectory })

    const baseRevision = resolveBaseRevision(testDirectory, 'HEAD')

    writeFileSync(componentFilePath, "<script>document.addEventListener('DOMContentLoaded', () => {})</script>\n")

    const currentResult = await scan({
      directory: testDirectory,
      files: [componentFilePath],
      rules: lifecycleRules
    })
    const baseline = await scanBaseline({
      repositoryDirectory: testDirectory,
      projectDirectory: testDirectory,
      files: [componentFilePath],
      baseRevision,
      scanOptions: {
        rules: lifecycleRules
      }
    })
    const introducedResult = filterIntroducedDiagnostics(
      currentResult,
      baseline.result,
      testDirectory,
      baseline.rootDirectory
    )

    expect(currentResult.diagnostics).toEqual([
      expect.objectContaining({
        ruleId: 'astro-doctor/require-client-router-script-lifecycle'
      })
    ])
    expect(introducedResult.diagnostics).toEqual([])
  })

  test('reports migration findings introduced by an Astro 7 dependency-only upgrade', async () => {
    const packageFilePath = join(testDirectory, 'package.json')

    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(packageFilePath, migrationManifest('^6.0.0'))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      'export default defineConfig({ experimental: { advancedRouting: true }, markdown: { rehypePlugins: [slug] } })'
    )
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')
    execFileSync('git', ['add', '.'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'baseline'], { cwd: testDirectory })

    const baseRevision = resolveBaseRevision(testDirectory, 'HEAD')

    writeFileSync(packageFilePath, migrationManifest('^7.0.0'))

    const currentResult = await scan({
      directory: testDirectory,
      files: [packageFilePath]
    })
    const baseline = await scanBaseline({
      repositoryDirectory: testDirectory,
      projectDirectory: testDirectory,
      files: [packageFilePath],
      baseRevision,
      scanOptions: {}
    })
    const introducedResult = filterIntroducedDiagnostics(
      currentResult,
      baseline.result,
      testDirectory,
      baseline.rootDirectory
    )

    expect(introducedResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/no-legacy-astro-7-experimental-flags'
        }),
        expect.objectContaining({ ruleId: 'astro-doctor/no-legacy-astro-7-markdown' }),
        expect.objectContaining({ ruleId: 'astro-doctor/no-removed-astro-db' }),
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export'
        })
      ])
    )
  })

  test('preserves Astro 7 range context when the baseline has no installed dependencies', async () => {
    const configFilePath = join(testDirectory, 'astro.config.ts')

    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '>=6' } }))
    writeFileSync(configFilePath, 'export default defineConfig({})\n')
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')
    execFileSync('git', ['add', '.'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'baseline'], { cwd: testDirectory })

    mkdirSync(join(testDirectory, 'node_modules', 'astro'), { recursive: true })
    writeFileSync(join(testDirectory, 'node_modules', 'astro', 'package.json'), JSON.stringify({ version: '7.3.5' }))
    writeFileSync(configFilePath, 'export default defineConfig({})\n\n')

    const baseRevision = resolveBaseRevision(testDirectory, 'HEAD')
    const currentResult = await scan({
      directory: testDirectory,
      files: [configFilePath]
    })
    const baseline = await scanBaseline({
      repositoryDirectory: testDirectory,
      projectDirectory: testDirectory,
      files: [configFilePath],
      baseRevision,
      scanOptions: {}
    })
    const introducedResult = filterIntroducedDiagnostics(
      currentResult,
      baseline.result,
      testDirectory,
      baseline.rootDirectory
    )

    expect(currentResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export'
        })
      ])
    )
    expect(introducedResult.diagnostics).toEqual([])
  })

  test('scans a baseline when the repository archive exceeds the child process buffer', async () => {
    const astroFilePath = join(testDirectory, 'index.astro')
    const largeFilePath = join(testDirectory, 'large.bin')

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" alt="Hero" />')
    writeFileSync(largeFilePath, Buffer.alloc(ARCHIVE_REGRESSION_FILE_SIZE_BYTES))
    execFileSync('git', ['add', '.'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'large baseline'], { cwd: testDirectory })

    const baseRevision = resolveBaseRevision(testDirectory, 'HEAD')
    const baseline = await scanBaseline({
      repositoryDirectory: testDirectory,
      projectDirectory: testDirectory,
      files: [astroFilePath],
      baseRevision,
      scanOptions: {}
    })

    expect(baseline.result.fileCount).toBe(1)
  })

  test('matches wording changes without absorbing added occurrences, severity changes or different reasons', async () => {
    writeFileSync(join(testDirectory, 'index.astro'), '<script is:inline src="/analytics.js"></script>')
    const result = await scan({ directory: testDirectory })
    expect(result.diagnostics).toHaveLength(1)
    const previous = {
      ...result,
      diagnostics: result.diagnostics.map(item => ({ ...item, message: 'Previous wording', line: item.line + 1 }))
    }
    const baseline = createPersistentBaseline(previous, testDirectory)
    expect(filterPersistentBaselineDiagnostics(result, baseline, testDirectory).diagnostics).toEqual([])
    expect(filterIntroducedDiagnostics(result, previous, testDirectory, testDirectory).diagnostics).toEqual([])
    const repeated = { ...result, diagnostics: [...result.diagnostics, ...result.diagnostics] }
    expect(filterPersistentBaselineDiagnostics(repeated, baseline, testDirectory).diagnostics).toHaveLength(1)
    const changedReason = {
      ...result,
      diagnostics: result.diagnostics.map(item => ({ ...item, messageId: 'differentReason' }))
    }
    expect(filterPersistentBaselineDiagnostics(changedReason, baseline, testDirectory).diagnostics).toHaveLength(1)
    const strict = await scan({ directory: testDirectory, rules: { 'astro-doctor/no-blocking-script': 'error' } })
    expect(filterPersistentBaselineDiagnostics(strict, baseline, testDirectory).diagnostics).toHaveLength(1)
  })

  test('reads and prunes v1 baselines after a wording change without accepting new debt', async () => {
    writeFileSync(
      join(testDirectory, 'index.astro'),
      '<script is:inline src="/analytics.js"></script>\n<img src="/new.png" />'
    )
    const result = await scan({ directory: testDirectory })
    const file = join(testDirectory, 'baseline.json')
    const fingerprint = ['index.astro', 'astro-doctor/no-blocking-script', 'warning', 'Previous wording'].join('\0')
    writeFileSync(
      file,
      JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), entries: [{ fingerprint, count: 2 }] })
    )
    const legacy = readPersistentBaseline(file)
    const filtered = filterPersistentBaselineDiagnostics(result, legacy, testDirectory)
    expect(filtered.baselineProgress).toEqual({ existingCount: 1, newCount: 2, resolvedCount: 1 })
    const migrated = prunePersistentBaseline(result, legacy, testDirectory)
    expect(migrated.version).toBe(2)
    expect(migrated.entries).toMatchObject([{ count: 1 }])
    expect(filterPersistentBaselineDiagnostics(result, migrated, testDirectory).diagnostics).toEqual(
      filtered.diagnostics
    )
  })

  test('reports only new missing schema entries when a reader already used another documented key', async () => {
    mkdirSync(join(testDirectory, 'src'))
    const reader = join(testDirectory, 'src', 'settings.astro')
    writeFileSync(
      join(testDirectory, '.env.example'),
      '# APP_URL and APP_PORT\nAPP_URL=value\nAPP_PORT=example\nAPP_DEBUG=off\n'
    )
    const options = { directory: testDirectory, files: [reader] }
    writeFileSync(reader, '<p>{import.meta.env.APP_URL}</p>')
    const previous = await scan(options)
    writeFileSync(
      reader,
      '---\nconst {APP_URL,APP_PORT: port}=import.meta.env\n---\n<p>{APP_URL} {port} {import.meta.env.APP_PORT}</p>'
    )
    const current = await scan(options)
    const introduced = filterIntroducedDiagnostics(current, previous, testDirectory, testDirectory)
    expect(current.diagnostics).toHaveLength(2)
    expect(introduced.diagnostics[0]?.message).toContain('APP_PORT')
    expect(introduced.diagnostics).toMatchObject([
      {
        line: 3,
        messageId: 'APP_PORT',
        ruleId: 'astro-doctor/prefer-env-schema'
      }
    ])
  })

  test('does not hide a different public variable when the total is unchanged', async () => {
    const file = join(testDirectory, '.env.example')
    writeFileSync(file, 'PUBLIC_TOKEN=example')
    const previous = await scan({ directory: testDirectory })
    writeFileSync(file, 'PUBLIC_SECRET=example')
    const current = await scan({ directory: testDirectory })
    expect(filterIntroducedDiagnostics(current, previous, testDirectory, testDirectory).diagnostics).toHaveLength(1)
  })

  test('writes and applies a persistent baseline', async () => {
    const astroFilePath = join(testDirectory, 'index.astro')
    const baselineFilePath = join(testDirectory, '.astro-doctor-baseline.json')

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" />')

    const initialResult = await scan({ directory: testDirectory })
    const baseline = createPersistentBaseline(initialResult, testDirectory)

    writePersistentBaseline(baselineFilePath, baseline)

    const loadedBaseline = readPersistentBaseline(baselineFilePath)
    const filteredResult = filterPersistentBaselineDiagnostics(initialResult, loadedBaseline, testDirectory)

    expect(loadedBaseline.version).toBe(2)
    expect(filteredResult.diagnostics).toEqual([])
    expect(filteredResult.score).toBe(100)
  })

  test('keeps findings introduced after a persistent baseline was created', async () => {
    const astroFilePath = join(testDirectory, 'index.astro')

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" alt="Hero" />')

    const initialResult = await scan({ directory: testDirectory })
    const baseline = createPersistentBaseline(initialResult, testDirectory)

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" />')

    const currentResult = await scan({ directory: testDirectory })
    const filteredResult = filterPersistentBaselineDiagnostics(currentResult, baseline, testDirectory)

    expect(filteredResult.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/no-missing-alt' })])
    )
  })

  test('rejects an unsupported persistent baseline version', () => {
    const baselineFilePath = join(testDirectory, '.astro-doctor-baseline.json')

    writeFileSync(
      baselineFilePath,
      JSON.stringify({
        version: 999,
        generatedAt: new Date().toISOString(),
        entries: []
      })
    )

    expect(() => readPersistentBaseline(baselineFilePath)).toThrow('Unsupported baseline version')
  })
})
