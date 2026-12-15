import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { getAstroEcosystemRules } from '@santi020k/eslint-plugin-astro-doctor'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { runCli } from '../src/cli.js'
import type { JsonReport } from '../src/types.js'

describe('runCli', () => {
  let testDirectory: string

  beforeEach(() => {
    testDirectory = join(tmpdir(), `astro-doctor-cli-test-${Date.now()}`)
    mkdirSync(testDirectory, { recursive: true })
    execFileSync('git', ['init'], { cwd: testDirectory })
    execFileSync('git', ['config', 'user.email', 'astro-doctor@example.com'], {
      cwd: testDirectory
    })
    execFileSync('git', ['config', 'user.name', 'Astro Doctor'], {
      cwd: testDirectory
    })
    process.exitCode = undefined
  })

  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(testDirectory, { recursive: true, force: true })
    process.exitCode = undefined
  })

  test('requires actual templates even when a project diagnostic adds a file to the report', async () => {
    writeFileSync(join(testDirectory, 'package.json'), '{}')
    writeFileSync(
      join(testDirectory, 'doctor.config.json'),
      JSON.stringify({ rules: { 'astro-doctor/prefer-pnpm': 'warn' } })
    )
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    await runCli(['--dir', testDirectory, '--require-files', '--json', '--fail-on', 'off'])

    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('No .astro files'))
    expect(JSON.parse(String(consoleLog.mock.calls[0]?.[0]))).toMatchObject({
      fileCount: 1,
      astroFileCount: 0,
      warningCount: 1
    })
  })

  test('protects baseline updates when a full checkout is empty', async () => {
    const outputPath = join(testDirectory, 'baseline.json')

    vi.spyOn(console, 'error').mockImplementation(vi.fn())
    await runCli(['baseline', 'update', '--dir', testDirectory, '--output', outputPath, '--require-files'])

    expect(process.exitCode).toBe(1)
    expect(existsSync(outputPath)).toBe(false)
  })

  test('publishes the missing-files failure on GitHub annotation stdout', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['--dir', testDirectory, '--format', 'github', '--require-files', '--fail-on', 'off'])

    expect(process.exitCode).toBe(1)
    expect(consoleLog).toHaveBeenCalledWith(expect.stringContaining('::error title=require-files::No .astro files'))
  })

  test('fails an empty workspace only with --require-files and preserves explicit partial scans', async () => {
    const manifest = join(testDirectory, 'changed.txt')
    const project = join(testDirectory, 'apps', 'website')

    mkdirSync(join(project, 'generated.astro'), { recursive: true })
    writeFileSync(join(testDirectory, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n')
    writeFileSync(join(project, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(manifest, 'apps/website/README.md\n')
    const common = ['--dir', testDirectory, '--json', '--threshold', '100']
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    vi.spyOn(console, 'error').mockImplementation(vi.fn())
    await runCli(common)
    expect(process.exitCode).toBeUndefined()
    await runCli([...common, '--require-files', '--changed-files-from', manifest])
    expect(process.exitCode).toBeUndefined()
    await runCli([...common, '--require-files'])
    expect(process.exitCode).toBe(1)
    expect(consoleLog).toHaveBeenCalledTimes(3)
    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      astroFileCount: 0,
      projects: [{ astroFileCount: 0 }]
    })
  })

  test.each([['--diff', 'HEAD'], ['--scope', 'changed', '--base', 'HEAD'], ['--staged']])(
    'keeps empty partial scans successful with valid JSON for %s',
    async (...selection) => {
      execFileSync('git', ['commit', '--allow-empty', '-m', 'initial'], { cwd: testDirectory })
      const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

      await runCli(['--dir', testDirectory, '--require-files', '--json', ...selection])

      expect(process.exitCode).toBeUndefined()
      expect(consoleLog).toHaveBeenCalledTimes(1)
      expect(JSON.parse(String(consoleLog.mock.calls[0]?.[0]))).toMatchObject({ astroFileCount: 0 })
    }
  )

  test('assigns manifest paths relative to the workspace and scans each template once', async () => {
    const nestedDirectory = join(testDirectory, 'apps', 'one')
    const changedFiles = join(testDirectory, 'changed-files.txt')

    mkdirSync(nestedDirectory, { recursive: true })
    writeFileSync(join(testDirectory, 'index.astro'), '<p>Root</p>')
    writeFileSync(join(nestedDirectory, 'index.astro'), '<img src="/item.png" />')
    writeFileSync(join(nestedDirectory, 'package.json'), JSON.stringify({ name: 'one', packageManager: 'pnpm@10' }))
    writeFileSync(join(testDirectory, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n")
    writeFileSync(
      join(testDirectory, 'doctor.config.json'),
      JSON.stringify({ rules: { 'astro-doctor/use-astro-image': 'off' } })
    )
    writeFileSync(
      join(nestedDirectory, 'doctor.config.json'),
      JSON.stringify({
        overrides: [{ files: ['index.astro'], rules: { 'astro-doctor/no-missing-alt': 'error' } }]
      })
    )
    writeFileSync(changedFiles, 'apps/one/index.astro\n./apps/one/index.astro\n')
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const common = ['--dir', testDirectory, '--json', '--fail-on', 'off']

    await runCli([...common, '--project', '.,one,apps/one', '--changed-files-from', changedFiles])
    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      fileCount: 1,
      astroFileCount: 1,
      diagnostics: [{ ruleId: 'astro-doctor/no-missing-alt', severity: 'error' }],
      projects: [{ astroFileCount: 0 }, { name: 'one', astroFileCount: 1 }]
    })

    await runCli([...common, '--project', '.', '--require-files'])
    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      astroFileCount: 2,
      projects: [{ astroFileCount: 2 }]
    })
    expect(process.exitCode).toBeUndefined()
  })

  test('changed scope emits only diagnostics introduced since the base', async () => {
    const astroFilePath = join(testDirectory, 'index.astro')

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" alt="Hero" />')
    execFileSync('git', ['add', 'index.astro'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'baseline'], { cwd: testDirectory })
    const baseRevision = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: testDirectory,
      encoding: 'utf8'
    }).trim()

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" />')
    execFileSync('git', ['add', 'index.astro'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'change'], { cwd: testDirectory })

    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['--dir', testDirectory, '--scope', 'changed', '--base', baseRevision, '--json', '--fail-on', 'off'])

    const report = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0])) as JsonReport

    expect(report.scope).toBe('changed')
    expect(report.diagnostics).toHaveLength(1)
    expect(report.diagnostics[0]?.ruleId).toBe('astro-doctor/no-missing-alt')
  })

  test('changed scope filters introduced diagnostics once in nested workspace projects', async () => {
    const projectDirectory = join(testDirectory, 'apps', 'site')
    const astroFilePath = join(projectDirectory, 'index.astro')

    mkdirSync(projectDirectory, { recursive: true })
    writeFileSync(join(testDirectory, 'pnpm-workspace.yaml'), "packages:\n  - '.'\n  - 'apps/*'\n")
    writeFileSync(
      join(testDirectory, 'package.json'),
      JSON.stringify({ name: 'root', dependencies: { astro: '^7.0.0' } })
    )
    writeFileSync(
      join(projectDirectory, 'package.json'),
      JSON.stringify({ name: 'site', dependencies: { astro: '^7.0.0' } })
    )
    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" alt="Hero" />')
    execFileSync('git', ['add', '.'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'baseline'], { cwd: testDirectory })

    const baseRevision = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: testDirectory,
      encoding: 'utf8'
    }).trim()

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" />')
    execFileSync('git', ['add', '.'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'change'], { cwd: testDirectory })

    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['--dir', testDirectory, '--scope', 'changed', '--base', baseRevision, '--json', '--fail-on', 'off'])

    const report = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0])) as JsonReport

    expect(report.projects).toHaveLength(2)
    expect(report).toMatchObject({ astroFileCount: 1 })
    expect(report.projects?.find(project => project.name === 'root')).toMatchObject({ fileCount: 0 })
    expect(report.diagnostics).toHaveLength(1)
    expect(report.diagnostics[0]?.ruleId).toBe('astro-doctor/no-missing-alt')
  })

  test('changed scope applies overrides to the baseline scan', async () => {
    const astroFilePath = join(testDirectory, 'index.astro')

    writeFileSync(
      join(testDirectory, 'doctor.config.json'),
      JSON.stringify({
        overrides: [
          {
            files: ['index.astro'],
            rules: {
              'astro-doctor/no-missing-alt': 'error'
            }
          }
        ]
      })
    )
    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" />')
    execFileSync('git', ['add', '.'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'baseline'], { cwd: testDirectory })

    const baseRevision = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: testDirectory,
      encoding: 'utf8'
    }).trim()

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" />\n')
    execFileSync('git', ['add', '.'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'change'], { cwd: testDirectory })

    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['--dir', testDirectory, '--scope', 'changed', '--base', baseRevision, '--json', '--fail-on', 'off'])

    const report = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0])) as JsonReport

    expect(report.diagnostics).toEqual([])
  })

  test('changed scope applies overrides to workspace project baseline scans', async () => {
    const projectDirectory = join(testDirectory, 'apps', 'site')
    const astroFilePath = join(projectDirectory, 'index.astro')

    mkdirSync(projectDirectory, { recursive: true })
    writeFileSync(join(testDirectory, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n")
    writeFileSync(
      join(testDirectory, 'doctor.config.json'),
      JSON.stringify({
        overrides: [
          {
            files: ['index.astro'],
            rules: {
              'astro-doctor/no-missing-alt': 'error'
            }
          }
        ]
      })
    )
    writeFileSync(
      join(projectDirectory, 'package.json'),
      JSON.stringify({ name: 'site', dependencies: { astro: '^7.0.0' } })
    )
    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" />')
    execFileSync('git', ['add', '.'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'baseline'], { cwd: testDirectory })

    const baseRevision = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: testDirectory,
      encoding: 'utf8'
    }).trim()

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" />\n')
    execFileSync('git', ['add', '.'], { cwd: testDirectory })
    execFileSync('git', ['commit', '-m', 'change'], { cwd: testDirectory })

    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['--dir', testDirectory, '--scope', 'changed', '--base', baseRevision, '--json', '--fail-on', 'off'])

    const report = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0])) as JsonReport

    expect(report.diagnostics).toEqual([])
  })

  test('uses an explicit changed-files manifest instead of a Git diff', async () => {
    const selectedFilePath = join(testDirectory, 'selected.astro')
    const ignoredFilePath = join(testDirectory, 'ignored.astro')
    const changedFilesPath = join(testDirectory, 'changed-files.txt')

    writeFileSync(selectedFilePath, '---\n---\n<img src="/selected.png" />')
    writeFileSync(ignoredFilePath, '---\n---\n<img src="/ignored.png" />')
    writeFileSync(changedFilesPath, 'selected.astro\n')

    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['--dir', testDirectory, '--changed-files-from', changedFilesPath, '--json', '--fail-on', 'off'])

    const report = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0])) as JsonReport

    expect(report.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          filePath: selectedFilePath,
          ruleId: 'astro-doctor/no-missing-alt'
        })
      ])
    )
    expect(report.diagnostics).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          filePath: ignoredFilePath
        })
      ])
    )
  })

  test.each([
    [['--format', 'xml'], 'Unknown format'],
    [['--fail-on', 'sometimes'], 'Unknown fail-on'],
    [['--threshold', '101'], 'Invalid threshold'],
    [['--unknown'], 'Unknown option'],
    [['--dir'], 'requires a value'],
    [['init', '--unknown'], 'Unknown option'],
    [['install', '--unknown'], 'Unknown option']
  ])('rejects invalid arguments: %j', async (argumentsList, expectedMessage) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    await runCli(argumentsList)

    expect(process.exitCode).toBe(1)
    expect(String(consoleError.mock.calls.at(-1)?.[0])).toContain(expectedMessage)
  })

  test('creates and applies a persistent baseline from the CLI', async () => {
    const astroFilePath = join(testDirectory, 'index.astro')
    const baselineFilePath = join(testDirectory, 'baseline.json')

    writeFileSync(astroFilePath, '---\n---\n<img src="/hero.png" />')

    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['baseline', 'create', '--dir', testDirectory, '--output', baselineFilePath])

    expect(consoleLog).toHaveBeenCalledWith(expect.stringContaining('Baseline written'))

    consoleLog.mockClear()

    await runCli(['--dir', testDirectory, '--baseline', baselineFilePath, '--json', '--fail-on', 'off'])

    const report = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0])) as JsonReport

    expect(report.diagnostics).toEqual([])
  })

  test('emits clean SARIF to stdout', async () => {
    writeFileSync(join(testDirectory, 'index.astro'), '---\n---\n<img src="/hero.png" />')

    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['--dir', testDirectory, '--format', 'sarif', '--fail-on', 'off'])

    expect(consoleLog).toHaveBeenCalledTimes(1)

    const report = JSON.parse(String(consoleLog.mock.calls[0]?.[0])) as {
      version: string
      runs: readonly unknown[]
    }

    expect(report.version).toBe('2.1.0')
    expect(report.runs).toHaveLength(1)
  })

  test('all keeps optional setup notices out of the score and JSON across projects', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(vi.fn())

    writeFileSync(join(testDirectory, 'pnpm-workspace.yaml'), 'packages: ["apps/*"]')
    for (const app of ['docs', 'web']) {
      const directory = join(testDirectory, 'apps', app)
      mkdirSync(directory, { recursive: true })
      writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: app, dependencies: { astro: '^7.0.0' } }))
      writeFileSync(join(directory, 'doctor.config.json'), JSON.stringify({ preset: 'all' }))
      writeFileSync(join(directory, 'index.astro'), '<p>Hello</p>')
    }

    await runCli(['--dir', testDirectory, '--json'])
    expect(process.exitCode).toBeUndefined()
    expect(consoleLog).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(consoleLog.mock.calls[0]?.[0]))).toMatchObject({
      score: 100,
      astroFileCount: 2,
      diagnostics: []
    })
    const missingProvider = getAstroEcosystemRules('all')['astro/jsx-a11y/alt-text'] === 'off'
    expect(consoleWarn).toHaveBeenCalledTimes(missingProvider ? 1 : 0)
    expect(consoleWarn.mock.calls.some(([message]) => String(message).includes('eslint-plugin-jsx-a11y'))).toBe(
      missingProvider
    )
  })

  test('accepts the all preset and runs all-only upstream rules', async () => {
    writeFileSync(join(testDirectory, 'index.astro'), '---\n---\n<div id="example" class="example">Content</div>')

    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(vi.fn())

    await runCli(['--dir', testDirectory, '--preset', 'all', '--json', '--fail-on', 'off'])

    const report = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0])) as JsonReport
    expect(report.diagnostics.every(diagnostic => diagnostic.line > 0)).toBe(true)
    expect(consoleWarn).toHaveBeenCalledTimes(
      getAstroEcosystemRules('all')['astro/jsx-a11y/alt-text'] === 'off' ? 1 : 0
    )

    expect(report.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro/sort-attributes'
        })
      ])
    )
  })
})
