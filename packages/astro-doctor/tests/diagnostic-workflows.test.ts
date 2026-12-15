import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { filterIntroducedDiagnostics, readPersistentBaseline } from '../src/baseline.js'
import { runCli } from '../src/cli.js'
import { getPresetRules } from '../src/presets.js'
import { scan } from '../src/scanner/index.js'
import { formatFixDiff } from '../src/utils/format-fix-diff.js'
import { runWhy } from '../src/why.js'

describe('diagnostic workflows', () => {
  let directory: string

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'astro-doctor-workflows-'))
    process.exitCode = undefined
  })

  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(directory, { recursive: true, force: true })
    process.exitCode = undefined
  })

  test('honors image exceptions from Doctor config in the CLI without exempting alt text', async () => {
    const rule = 'astro-doctor/use-astro-image'
    const config = {
      rules: { [rule]: ['warn', { optimizedPaths: ['/generated/'] }] },
      overrides: [
        {
          files: ['preview.astro'],
          rules: { [rule]: ['error', { optimizedHelpers: [{ from: './gallery', name: 'preview' }] }] }
        }
      ]
    }
    writeFileSync(join(directory, 'doctor.config.json'), JSON.stringify(config))
    writeFileSync(join(directory, 'index.astro'), '<img src="/generated/card.webp" />')
    writeFileSync(
      join(directory, 'preview.astro'),
      '---\nimport { preview } from "./gallery"\n---\n<img src={preview(slug)} alt="Card" /><img src="/new.jpg" alt="Other" />'
    )
    const log = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    await runCli(['--dir', directory, '--json', '--no-telemetry', '--fail-on', 'off'])
    const report: unknown = JSON.parse(String(log.mock.calls.at(-1)?.[0]))
    expect(report).toMatchObject({ errorCount: 2, warningCount: 0 })
    expect(report).toHaveProperty(
      'diagnostics',
      expect.arrayContaining([
        expect.objectContaining({ ruleId: 'astro-doctor/no-missing-alt' }),
        expect.objectContaining({ ruleId: rule, severity: 'error', filePath: join(directory, 'preview.astro') })
      ])
    )
    await runCli(['explain-config', 'preview.astro', '--dir', directory, '--json'])
    expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toMatchObject({ rules: { [rule]: 'error' } })
  })

  test.each(['scan', 'why'])('reports config typos on stderr without a stack trace in %s', async command => {
    writeFileSync(
      join(directory, 'doctor.config.json'),
      JSON.stringify({ rules: { 'astro-doctor/no-blocking-scripts': 'off' } })
    )
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    vi.spyOn(process, 'cwd').mockReturnValue(directory)
    await runCli(command === 'scan' ? ['--json', '--no-telemetry'] : ['why', 'index.astro:1', '--no-telemetry'])

    expect(process.exitCode).toBe(1)
    expect(consoleLog).not.toHaveBeenCalled()
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      'Failed to load doctor.config.json: Unknown rule "astro-doctor/no-blocking-scripts" in rules. Did you mean "astro-doctor/no-blocking-script"?'
    )
  })

  test('explains only the requested file when a dependency change also triggers config audits', async () => {
    writeFileSync(
      join(directory, 'package.json'),
      JSON.stringify({ dependencies: { astro: '^7.0.0', '@astrojs/db': '^0.1.0' } })
    )
    writeFileSync(join(directory, 'astro.config.ts'), 'export default { markdown: { remarkPlugins: [toc] } }')
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runWhy('package.json:1', directory)

    const output = consoleLog.mock.calls.flat().join('\n')

    expect(output).toContain('no-removed-astro-db')
    expect(output).toContain('Why this matters')
    expect(output).not.toContain('no-legacy-astro-7-markdown')
  })

  test.each(['--scope', '--scope=changed'])('rejects introduced-only previews with %s', async scopeFlag => {
    writeFileSync(join(directory, 'index.astro'), '---\nconst title = process.env.SITE_TITLE\n---\n<h1>{title}</h1>')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    const scopeArguments = scopeFlag === '--scope' ? ['--scope', 'changed'] : [scopeFlag]

    await runCli(['--dir', directory, '--fix-dry-run', '--json', ...scopeArguments])
    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('--scope changed'))
    expect(consoleLog).not.toHaveBeenCalled()
  })

  test.each(['README.md', 'style.css', 'src/utils/helper.ts', 'src/utils/helper.js', 'src/utils/helper.mjs'])(
    'explains unsupported %s as excluded from discovery',
    async fileName => {
      mkdirSync(join(directory, 'src', 'utils'), { recursive: true })
      writeFileSync(join(directory, fileName), 'fixture')
      const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

      await runCli(['explain-config', fileName, '--dir', directory, '--json'])
      const explanation: unknown = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))

      expect(explanation).toMatchObject({ ignored: true, discoveryExcluded: true })
    }
  )

  test('scans and previews TypeScript frontmatter without a false clean score', async () => {
    const source = '---\nconst token: string = process.env.SECRET\n---\n<img src="/hero.png" />'
    const filePath = join(directory, 'index.astro')

    writeFileSync(filePath, source)

    const result = await scan({ directory })

    expect(result.score).toBeLessThan(100)
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: 'astro-doctor/no-process-env' }),
        expect.objectContaining({ ruleId: 'astro-doctor/no-missing-alt' })
      ])
    )

    const preview = await scan({ directory, fixDryRun: true })

    expect(preview.fixPreview?.changes[0]?.diff).toContain('+const token: string = import.meta.env.SECRET')
    expect(readFileSync(filePath, 'utf8')).toBe(source)
  })

  test('rejects malformed source instead of returning a clean ordinary scan', async () => {
    writeFileSync(join(directory, 'index.astro'), '---\nconst token =\n---\n<div />')

    await expect(scan({ directory })).rejects.toThrow('source could not be parsed')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    await runCli(['baseline', 'create', '--dir', directory])
    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('source could not be parsed'))
    expect(existsSync(join(directory, '.astro-doctor-baseline.json'))).toBe(false)
  })

  test('retains fatal diagnostics in the editor scan mode', async () => {
    writeFileSync(join(directory, 'index.astro'), '---\nconst token =\n---\n<div />')
    const result = await scan({ directory, failOnParseError: false })

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/parse-error', severity: 'error' })])
    )
    expect(result.score).toBeLessThan(100)
    await expect(scan({ directory, failOnParseError: false, fixDryRun: true })).rejects.toThrow(
      'source could not be parsed'
    )
  })

  test.each([
    { rootPreset: 'recommended', projectPreset: 'strict', lifecycleSeverity: 'error', cliPreset: undefined },
    { rootPreset: 'strict', projectPreset: 'recommended', lifecycleSeverity: undefined, cliPreset: undefined },
    { rootPreset: 'recommended', projectPreset: 'recommended', lifecycleSeverity: 'error', cliPreset: 'strict' },
    { rootPreset: 'recommended', projectPreset: 'recommended', lifecycleSeverity: 'error', cliPreset: 'all' }
  ])(
    'applies root=$rootPreset project=$projectPreset CLI=$cliPreset consistently',
    async ({ rootPreset, projectPreset, lifecycleSeverity, cliPreset }) => {
      const project = join(directory, 'apps', 'one')

      mkdirSync(project, { recursive: true })
      writeFileSync(join(directory, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n')
      writeFileSync(join(directory, 'doctor.config.json'), JSON.stringify({ preset: rootPreset }))
      writeFileSync(join(project, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
      writeFileSync(join(project, 'doctor.config.json'), JSON.stringify({ preset: projectPreset }))
      writeFileSync(
        join(project, 'index.astro'),
        '<ClientRouter /><script>document.addEventListener("DOMContentLoaded", () => {})</script>'
      )
      const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

      await runCli([
        'explain-config',
        'apps/one/index.astro',
        '--dir',
        directory,
        '--json',
        ...(cliPreset === undefined ? [] : ['--preset', cliPreset])
      ])
      const explanation = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0])) as {
        preset: string
        projectRules: Record<string, string>
      }

      expect(explanation.preset).toBe(cliPreset ?? projectPreset)
      expect(explanation.projectRules['astro-doctor/require-client-router-script-lifecycle']).toBe(lifecycleSeverity)

      await runCli([
        '--dir',
        directory,
        '--json',
        '--fail-on',
        'off',
        ...(cliPreset === undefined ? [] : ['--preset', cliPreset])
      ])
      const result = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0])) as { diagnostics: { ruleId: string }[] }

      expect(
        result.diagnostics.some(
          diagnostic => diagnostic.ruleId === 'astro-doctor/require-client-router-script-lifecycle'
        )
      ).toBe(lifecycleSeverity === 'error')
    }
  )

  test('workspace fix previews apply from the invocation root with distinct targets', async () => {
    writeFileSync(join(directory, 'pnpm-workspace.yaml'), "packages:\n  - '.'\n  - apps/*\n")
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: 'root', dependencies: { astro: '^7.0.0' } }))
    for (const name of ['one', 'two']) {
      const project = join(directory, 'apps', name)

      mkdirSync(project, { recursive: true })
      writeFileSync(join(project, 'package.json'), JSON.stringify({ name, dependencies: { astro: '^7.0.0' } }))
      writeFileSync(join(project, 'index.astro'), '---\nconst title = process.env.SITE_TITLE\n---\n<h1>{title}</h1>\n')
    }
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['--dir', directory, '--fix-dry-run', '--json', '--fail-on', 'off'])
    const result = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0])) as {
      fixPreview: { changes: { diff: string }[] }
    }
    const patch = `${result.fixPreview.changes.map(change => change.diff).join('\n')}\n`

    expect(result.fixPreview.changes).toHaveLength(2)
    expect(patch).toContain('a/apps/one/index.astro')
    expect(patch).toContain('a/apps/two/index.astro')
    expect(() => execFileSync('git', ['apply', '--check', '-'], { cwd: directory, input: patch })).not.toThrow()
  })

  test('previews fixes and remaining manual findings without writing source or cache', async () => {
    const filePath = join(directory, 'index.astro')
    const source = '---\nconst title = process.env.SITE_TITLE\n---\n<h1>{title}</h1>\n<img src="/hero.png" />\n'

    writeFileSync(filePath, source)

    const result = await scan({ directory, fixDryRun: true, cache: true })

    expect(readFileSync(filePath, 'utf8')).toBe(source)
    expect(result.fixPreview?.changes).toEqual([
      expect.objectContaining({
        filePath
      })
    ])
    expect(result.fixPreview?.changes[0]?.diff).toContain('+const title = import.meta.env.SITE_TITLE')

    expect(result.fixPreview?.fixedCount).toBeGreaterThan(0)
    expect(result.fixPreview?.remainingCount).toBeGreaterThan(0)
    expect(result.timings?.cacheEnabled).toBe(false)
    expect(existsSync(join(directory, '.astro-doctor'))).toBe(false)
  })

  test('emits fix preview as JSON and rejects contradictory fix flags', async () => {
    writeFileSync(join(directory, 'index.astro'), '---\nconst title = process.env.SITE_TITLE\n---\n<h1>{title}</h1>')
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    await runCli(['--dir', directory, '--fix-dry-run', '--json', '--fail-on', 'off'])

    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      fixPreview: { fixedCount: 1, remainingCount: 0 }
    })

    await runCli(['--dir', directory, '--fix-dry-run', '--fix'])

    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('cannot be combined'))
  })

  test('explains preset, ordered overrides and ignored files using scan configuration', async () => {
    mkdirSync(join(directory, 'src'), { recursive: true })
    writeFileSync(join(directory, 'src', 'index.astro'), '<div />')
    writeFileSync(
      join(directory, 'doctor.config.json'),
      JSON.stringify({
        preset: 'strict',
        ignore: ['src/index.astro'],
        overrides: [
          { files: ['src/**/*.astro'], rules: { 'astro-doctor/no-missing-alt': 'warn' } },
          { files: ['src/index.astro'], rules: { 'astro-doctor/no-missing-alt': 'off' } },
          { files: ['other/**'], rules: { 'astro-doctor/no-missing-lang': 'off' } }
        ]
      })
    )
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['explain-config', 'src/index.astro', '--dir', directory, '--json'])

    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      preset: 'strict',
      ignored: true,
      matchedOverrides: [0, 1],
      rules: { 'astro-doctor/no-missing-alt': 'off' }
    })
  })

  test('recounts preview findings after persistent and introduced baseline filtering', async () => {
    writeFileSync(join(directory, 'index.astro'), '<img src="/hero.png" alt="Hero" />')
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const initial = await scan({ directory })
    const preview = await scan({ directory, fixDryRun: true })

    expect(preview.fixPreview?.remainingCount).toBeGreaterThan(0)
    const introduced = filterIntroducedDiagnostics(preview, initial, directory, directory)

    expect(introduced.diagnostics).toEqual([])
    expect(introduced.fixPreview?.remainingCount).toBe(0)

    await runCli(['baseline', 'create', '--dir', directory])
    await runCli(['--dir', directory, '--baseline', '.astro-doctor-baseline.json', '--fix-dry-run', '--json'])

    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      diagnostics: [],
      errorCount: 0,
      warningCount: 0,
      score: 100,
      fixPreview: { remainingCount: 0 }
    })
  })

  test('rejects explaining files outside configured workspace projects', async () => {
    writeFileSync(join(directory, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n')
    writeFileSync(join(directory, 'doctor.config.json'), JSON.stringify({ projects: ['one'] }))
    for (const name of ['one', 'two']) {
      const project = join(directory, 'apps', name)

      mkdirSync(project, { recursive: true })
      writeFileSync(join(project, 'package.json'), JSON.stringify({ name, dependencies: { astro: '^7.0.0' } }))
      writeFileSync(join(project, 'index.astro'), '<div />')
    }
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    await runCli(['--dir', directory, '--json', '--fail-on', 'off'])
    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({ fileCount: 1 })
    consoleLog.mockClear()
    await runCli(['explain-config', 'apps/two/index.astro', '--dir', directory, '--json'])

    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('outside the selected projects'))
    expect(consoleLog).not.toHaveBeenCalled()
  })

  test('bounds distant fixes to separate applicable hunks', () => {
    const gapLength = 100
    const fileName = 'long page.astro'
    const original = [
      'before first',
      ...Array.from({ length: gapLength }, (_, index) => `untouched ${index}`),
      'before second',
      ''
    ].join('\n')
    const fixed = original.replace('before first', 'after first').replace('before second', 'after second')
    const patch = formatFixDiff(fileName, original, fixed)

    writeFileSync(join(directory, fileName), original)
    expect(patch.match(/^@@/gmu)).toHaveLength(2)
    expect(patch).not.toContain('untouched 50')
    execFileSync('git', ['apply', '--check', '-'], { cwd: directory, input: patch })
    execFileSync('git', ['apply', '-'], { cwd: directory, input: patch })
    expect(readFileSync(join(directory, fileName), 'utf8')).toBe(fixed)
  })

  test('reports baseline progress and prunes only resolved occurrences', async () => {
    const filePath = join(directory, 'index.astro')
    const baselinePath = join(directory, '.astro-doctor-baseline.json')

    writeFileSync(filePath, '<img src="/one.png" alt="One" /><img src="/two.png" alt="Two" />')
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['baseline', 'create', '--dir', directory])
    writeFileSync(filePath, '<img src="/one.png" />')
    await runCli(['--dir', directory, '--baseline', baselinePath, '--json', '--fail-on', 'off'])

    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      baselineProgress: { newCount: 1, existingCount: 1, resolvedCount: 1 }
    })

    await runCli(['baseline', 'prune', '--dir', directory])

    const baseline = readPersistentBaseline(baselinePath)

    expect(baseline.entries).toHaveLength(1)
    expect(baseline.entries[0]?.count).toBe(1)
    expect(baseline.entries[0]?.fingerprint).toContain('use-astro-image')

    await runCli(['baseline', 'prune', '--dir', directory])

    expect(readPersistentBaseline(baselinePath).entries).toEqual(baseline.entries)
  })

  test('does not report resolved findings for category-filtered scans or permit partial pruning', async () => {
    const filePath = join(directory, 'index.astro')

    writeFileSync(filePath, '<img src="/hero.png" />')
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    await runCli(['baseline', 'create', '--dir', directory])
    const baselinePath = join(directory, '.astro-doctor-baseline.json')
    const before = readFileSync(baselinePath, 'utf8')

    await runCli(['--dir', directory, '--category', 'security', '--baseline', baselinePath, '--json'])

    const report: unknown = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))

    expect(report).toMatchObject({ baselineProgress: { newCount: 0, existingCount: 0 } })
    expect(JSON.stringify(report)).not.toContain('resolvedCount')

    await runCli(['baseline', 'prune', '--dir', directory, '--category', 'security'])

    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('full scan'))
    expect(readFileSync(baselinePath, 'utf8')).toBe(before)
  })

  test('previews official Astro fixes and preserves source until fix is explicitly requested', async () => {
    const filePath = join(directory, 'index.astro')
    const source = '---\nconst message = "Hello"\n---\n<p set:text={message} />'

    writeFileSync(filePath, source)

    const preview = await scan({ directory, fixDryRun: true, rules: getPresetRules('strict') })

    expect(preview.fixPreview?.fixedCount).toBe(1)
    expect(preview.fixPreview?.changes[0]?.diff).toMatch(/\+<p\s*>\{message\}<\/p>/u)
    expect(readFileSync(filePath, 'utf8')).toBe(source)

    const fixed = await scan({ directory, fix: true, rules: getPresetRules('strict') })

    expect(fixed.diagnostics).toEqual(preview.diagnostics)
    expect(readFileSync(filePath, 'utf8')).toMatch(/<p\s*>\{message\}<\/p>/u)
  })

  test('returns empty previews for clean and empty projects', async () => {
    const empty = await scan({ directory, fixDryRun: true })

    expect(empty.fixPreview).toEqual({ changes: [], fixedCount: 0, remainingCount: 0 })
    writeFileSync(join(directory, 'index.astro'), '<p>Hello</p>')

    const clean = await scan({ directory, fixDryRun: true })

    expect(clean.fixPreview).toEqual(empty.fixPreview)
  })

  test('leaves the baseline unchanged when an Astro file cannot be parsed', async () => {
    const filePath = join(directory, 'index.astro')
    const baselinePath = join(directory, '.astro-doctor-baseline.json')

    writeFileSync(filePath, '<img src="/hero.png" />')
    vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    await runCli(['baseline', 'create', '--dir', directory])
    const before = readFileSync(baselinePath, 'utf8')

    writeFileSync(filePath, '---\nconst invalid = ;\n---\n<p>Hello</p>')
    await runCli(['baseline', 'prune', '--dir', directory])

    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('source could not be parsed'))
    expect(readFileSync(baselinePath, 'utf8')).toBe(before)
    await expect(scan({ directory, fixDryRun: true })).rejects.toThrow('source could not be parsed')
    consoleError.mockClear()
    await runCli(['--dir', directory, '--baseline', baselinePath, '--json'])
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('source could not be parsed'))
  })

  test.each([
    ['--scope', 'files'],
    ['--scope', 'changed'],
    ['--staged'],
    ['--no-lint'],
    ['--fix'],
    ['--fix-dry-run'],
    ['--changed-files-from', 'files.txt'],
    ['--project', 'site']
  ])('rejects partial baseline pruning with %j', async (...flags) => {
    vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    await runCli(['baseline', 'prune', '--dir', directory, ...flags])

    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('full scan'))
  })

  test('resolves deleted-file debt without adding new findings', async () => {
    const filePath = join(directory, 'index.astro')
    const baselinePath = join(directory, '.astro-doctor-baseline.json')

    writeFileSync(filePath, '<img src="/hero.png" />')
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['baseline', 'create', '--dir', directory])
    rmSync(filePath)
    await runCli(['--dir', directory, '--baseline', baselinePath, '--json'])

    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      baselineProgress: { newCount: 0, existingCount: 0, resolvedCount: 2 }
    })
    await runCli(['baseline', 'prune', '--dir', directory])
    expect(readPersistentBaseline(baselinePath).entries).toEqual([])
  })

  test('aggregates baseline progress across workspace projects and preserves project configuration', async () => {
    const firstProject = join(directory, 'apps', 'one')
    const secondProject = join(directory, 'apps', 'two')

    writeFileSync(join(directory, 'pnpm-workspace.yaml'), "packages:\n  - '.'\n  - apps/*\n")
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: 'root', dependencies: { astro: '^7.0.0' } }))
    for (const project of [firstProject, secondProject]) {
      mkdirSync(project, { recursive: true })
      writeFileSync(join(project, 'package.json'), JSON.stringify({ name: project, dependencies: { astro: '^7.0.0' } }))
      writeFileSync(join(project, 'index.astro'), '<img src="/hero.png" alt="Hero" />')
    }
    writeFileSync(
      join(firstProject, 'doctor.config.json'),
      JSON.stringify({
        overrides: [{ files: ['index.astro'], rules: { 'astro-doctor/no-missing-alt': 'warn' } }]
      })
    )
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['baseline', 'create', '--dir', directory])
    writeFileSync(join(firstProject, 'index.astro'), '<img src="/hero.png" />')
    await runCli([
      '--dir',
      directory,
      '--baseline',
      '.astro-doctor-baseline.json',
      '--json',
      '--fail-on',
      'off',
      '--require-files'
    ])

    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      astroFileCount: 2,
      baselineProgress: { newCount: 1, existingCount: 2, resolvedCount: 0 }
    })
    expect(process.exitCode).toBeUndefined()
    await runCli(['explain-config', 'apps/one/index.astro', '--dir', directory, '--json'])
    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      directory: firstProject,
      matchedOverrides: [0],
      rules: { 'astro-doctor/no-missing-alt': 'warn' }
    })
  })

  test('resolves configured fetch entrypoints instead of every source extension', async () => {
    mkdirSync(join(directory, 'source'), { recursive: true })
    mkdirSync(join(directory, 'src'), { recursive: true })
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(join(directory, 'astro.config.mjs'), "export default { srcDir: 'source', fetchFile: 'runtime' }")
    writeFileSync(join(directory, 'source/runtime.ts'), 'export const handler = {}')
    writeFileSync(join(directory, 'source/helper.ts'), 'export const helper = true')
    writeFileSync(join(directory, 'src/fetch.ts'), 'export const unused = true')
    const result = await scan({ directory, rules: { 'astro-doctor/require-fetch-default-export': 'warn' } })

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          filePath: join(directory, 'source/runtime.ts'),
          ruleId: 'astro-doctor/require-fetch-default-export'
        })
      ])
    )
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    const fixtures = [
      { fileName: 'source/runtime.ts', excluded: false },
      { fileName: 'source/helper.ts', excluded: true },
      { fileName: 'src/fetch.ts', excluded: true }
    ]

    await Array.fromAsync(fixtures, async ({ fileName, excluded }) => {
      await runCli(['explain-config', fileName, '--dir', directory, '--json'])
      const explanation: unknown = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))

      expect(explanation).toMatchObject({ discoveryExcluded: excluded, ignored: excluded })
    })
  })

  test('keeps project-audit explanations active despite template ignore patterns', async () => {
    writeFileSync(join(directory, 'astro.config.mjs'), 'export default { security: { checkOrigin: false } }')
    writeFileSync(join(directory, 'doctor.config.json'), JSON.stringify({ ignore: ['astro.config.mjs'] }))
    const result = await scan({ directory, ignore: ['astro.config.mjs'] })

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/no-disabled-origin-check' })])
    )
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['explain-config', 'astro.config.mjs', '--dir', directory, '--json'])
    const explanation: unknown = JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))

    expect(explanation).toMatchObject({ ignored: false, discoveryExcluded: false, ignorePatterns: [] })
  })

  test('explains missing files as errors and checks project audit rules independently', async () => {
    writeFileSync(join(directory, 'astro.config.mjs'), 'export default {}')
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    await runCli(['explain-config', 'astro.config.mjs', '--dir', directory, '--json'])

    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      rules: {},
      projectRules: { 'astro-doctor/no-disabled-origin-check': 'warn' }
    })
    await runCli(['explain-config', 'missing.astro', '--dir', directory])
    expect(process.exitCode).toBe(1)
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('existing file'))
  })

  test.each([
    ['before\n', 'after\n'],
    ['before', 'after'],
    ['', 'added\n'],
    ['removed\n', ''],
    ['unchanged\nbefore\nend\n', 'unchanged\nafter\nend\n'],
    ['same', 'same\n']
  ])('generates a valid unified patch for source %j', (original, fixed) => {
    const fileName = 'page with spaces.astro'

    writeFileSync(join(directory, fileName), original)
    const patch = formatFixDiff(fileName, original, fixed)

    execFileSync('git', ['apply', '--check', '-'], { cwd: directory, input: `${patch}\n` })
    execFileSync('git', ['apply', '-'], { cwd: directory, input: `${patch}\n` })
    expect(readFileSync(join(directory, fileName), 'utf8')).toBe(fixed)
  })

  test('explains hidden-file discovery exclusions without claiming a matching ignore pattern', async () => {
    writeFileSync(join(directory, '.hidden.astro'), '<p>Hello</p>')
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['explain-config', '.hidden.astro', '--dir', directory, '--json'])

    expect(JSON.parse(String(consoleLog.mock.calls.at(-1)?.[0]))).toMatchObject({
      ignored: true,
      discoveryExcluded: true,
      ignorePatterns: []
    })
    const result = await scan({ directory })

    expect(result.fileCount).toBe(0)
  })
})
