import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { runCli } from '../src/cli.js'

const run = async (...args: string[]) => {
  const output = vi.spyOn(console, 'log').mockImplementation(vi.fn()).mockClear()

  await runCli([...args, '--no-telemetry'])

  return output.mock.calls.flat().join('\n')
}

describe('analysis commands', () => {
  let directory: string
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'astro-doctor-analysis-'))
    mkdirSync(join(directory, 'dist'))
    mkdirSync(join(directory, 'src/components'), { recursive: true })
    mkdirSync(join(directory, 'src/pages'))
    writeFileSync(join(directory, 'dist/index.html'), '<script>example()</script>')
    const card = '<article><h2>Title</h2><p>Body</p><button>More</button></article>'

    writeFileSync(join(directory, 'src/pages/index.astro'), card)
    writeFileSync(join(directory, 'src/components/Card.astro'), card)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
    rmSync(directory, { recursive: true, force: true })
  })

  test.each(['runtime', 'islands', 'links', 'seo', 'duplicates', 'dead-code', 'audit', 'repos'])(
    'shows %s help',
    async command => {
      expect(await run(command, '--help')).toContain(`astro-doctor ${command}`)
      expect(process.exitCode).toBeUndefined()
    }
  )

  test.each([
    ['islands', 'pages.0.jsBytes', 9],
    ['dead-code', 'unused.0.filePath', 'src/components/Card.astro'],
    ['duplicates', 'groups.0.elementCount', 4]
  ])('prints only JSON for %s and keeps findings advisory', async (command, path, expected) => {
    const report: unknown = JSON.parse(await run(command, '--dir', directory, '--json'))

    expect(report).toHaveProperty(path, expected)
    expect(process.exitCode).toBeUndefined()
  })

  test.each([
    { args: ['--preset', 'strict'], expectedExit: 1 },
    { args: ['--fail-on', 'warning'], expectedExit: 1 },
    { args: ['--fail-on', 'off', '--threshold', '100'], expectedExit: 1 },
    { args: ['--preset', 'strict', '--fail-on', 'off'], expectedExit: undefined }
  ])('keeps the integration findings in stdout JSON while enforcing $args', async ({ args, expectedExit }) => {
    writeFileSync(
      join(directory, 'astro.config.mjs'),
      "import sitemap from '@astrojs/sitemap'; export default {output: 'server', integrations: [sitemap()]}"
    )
    vi.spyOn(console, 'error').mockImplementation(vi.fn())

    const report: unknown = JSON.parse(await run('--dir', directory, '--json', ...args))

    expect(report).toHaveProperty(
      'diagnostics',
      expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/require-sitemap-site' })])
    )
    expect(process.exitCode).toBe(expectedExit)
  })

  test.each(['links', 'seo'])('reports %s findings in JSON with configurable exit status', async command => {
    writeFileSync(join(directory, 'dist/index.html'), '<a href="/missing">Page</a>')
    const args = [command, '--dir', directory, '--out-dir', 'dist', '--site', 'https://example.org']
    const result: unknown = JSON.parse(await run(...args, '--json'))

    expect(result).toHaveProperty('pageCount', 1)
    expect(result).toHaveProperty('issues', expect.arrayContaining([expect.objectContaining({ severity: 'error' })]))
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined

    expect(await run(...args, '--fail-on=off')).toContain('index.html')
    expect(process.exitCode).toBeUndefined()
  })

  test('combines build issues into one report and enforces the strictest budget', async () => {
    writeFileSync(
      join(directory, 'dist/index.html'),
      '<title>Home</title><script>test()</script><a href="/missing">Link</a>'
    )
    const args = ['audit', '-d', directory, '--max-js-kb', '0', '--require-json-ld']
    const report: unknown = JSON.parse(await run(...args, '--json'))
    expect(report).toMatchObject({
      pageCount: 1,
      islands: { pages: [{ jsBytes: 6 }] }
    })
    for (const code of ['broken-link', 'missing-description', 'missing-json-ld', 'island-budget']) {
      expect(report).toHaveProperty('issues', expect.arrayContaining([expect.objectContaining({ code })]))
    }
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
    expect(await run(...args, '--fail-on', 'off')).toContain('0 islands')
    expect(process.exitCode).toBeUndefined()
  })

  test.each([
    ['audit', 'missing-title'],
    ['seo', 'missing-title'],
    ['links', 'broken-link'],
    ['islands', 'island-budget'],
    ['duplicates', 'duplicate-template'],
    ['dead-code', 'unused-component']
  ])('formats %s findings as GitHub annotations', async (command, code) => {
    writeFileSync(join(directory, 'dist/index.html'), '<script>example()</script>\n<a href="/absent">Go</a>')
    const output = await run(
      command,
      '-d',
      directory,
      '--format',
      'github',
      ...(command === 'islands' ? ['--max-js-kb=0'] : [])
    )
    expect(output).toContain(`title=${code}::`)
    expect(output.split('\n').every(line => /^::(warning|error) file=/u.test(line))).toBe(true)
  })

  test('points to the build path and line of the failed reference', async () => {
    writeFileSync(join(directory, 'dist/index.html'), '<p>Page</p>\n<a href="/gone">Go</a>')
    expect(await run('links', '-d', directory, '--format', 'github')).toContain('dist/index.html,line=2,col=1')
  })

  test('supports route exclusions across all combined checks', async () => {
    writeFileSync(join(directory, 'dist/skip.html'), '<a href="/gone">Link</a>')
    const report: unknown = JSON.parse(await run('audit', '-d', directory, '--json', '--exclude', 'skip.html'))
    expect(report).toMatchObject({ pageCount: 1, islands: { pages: [{ filePath: 'index.html' }] } })
    expect(report).not.toHaveProperty(
      'issues',
      expect.arrayContaining([expect.objectContaining({ code: 'broken-link' })])
    )
  })

  test('reports environment failures against the manifest', async () => {
    const output = await run('env', '-d', directory, '--format', 'github')
    expect(output).toContain('package.json,line=1,col=1,title=env-manifest')
    expect(process.exitCode).toBe(1)
  })

  test('supports repository warning gates in GitHub format', async () => {
    mkdirSync(join(directory, '.git'))
    writeFileSync(join(directory, 'package.json'), '{"dependencies":{"astro":"7"}}')
    writeFileSync(join(directory, 'astro.config.ts'), "export default {outDir:'missing'}")
    const output = await run('repos', '-d', directory, '--format', 'github', '--fail-on', 'warning')
    expect(output).toContain('package.json,line=1,col=1,title=missing-build')
    expect(process.exitCode).toBe(1)
  })

  test('documents library scans and requires an explicit scan', async () => {
    expect(await run('repos', '--help')).toContain('--include-libraries')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())
    await run('repos', '-d', directory, '--include-libraries')
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('--include-libraries requires --scan'))
    expect(process.exitCode).toBe(1)
  })

  test('reports library diagnostics in JSON and GitHub annotations and gates on their severity', async () => {
    const packagePath = join(directory, 'cards')
    mkdirSync(join(packagePath, '.git'), { recursive: true })
    writeFileSync(join(packagePath, 'package.json'), '{"dependencies":{"astro":"7"}}')
    writeFileSync(join(packagePath, 'Card.astro'), '<div set:html={content} />')
    const args = ['repos', '--dir', directory, '--scan', '--include-libraries']
    const result: unknown = JSON.parse(await run(...args, '--json'))
    expect(result).toMatchObject({
      projects: [{ directory: 'cards', kind: 'library', scan: { scope: 'templates', warnings: 1 } }],
      issues: [{ filePath: 'cards/Card.astro', code: 'astro-doctor/no-set-html' }]
    })
    expect(process.exitCode).toBeUndefined()
    const output = await run(...args, '--format', 'github', '--fail-on', 'warning')
    expect(output).toContain('cards/Card.astro,line=1')
    expect(output).toContain('title=no-set-html::')
    expect(process.exitCode).toBe(1)
  })

  test('allows warnings by default and supports a warning gate for SEO', async () => {
    writeFileSync(join(directory, 'dist/index.html'), '<title>Home</title>')
    expect(await run('seo', '-d', directory)).toContain('missing-description')
    expect(process.exitCode).toBeUndefined()
    await run('seo', '-d', directory, '--fail-on', 'warning')
    expect(process.exitCode).toBe(1)
  })

  test('fails a requested build budget while still emitting a report', async () => {
    const report: unknown = JSON.parse(
      await run('islands', '-d', directory, '--out-dir=dist', '--max-js-kb', '0', '--json')
    )

    expect(report).toHaveProperty('pages.0.violations.0', expect.stringContaining('0 kB'))
    expect(process.exitCode).toBe(1)
  })

  test.each(['duplicates', 'dead-code'])('supports source exclusions with %s', async command => {
    const output = await run(command, '--dir', directory, '--ignore', 'src/components/**')

    expect(output).not.toContain('Card.astro')
    expect(process.exitCode).toBeUndefined()
  })

  test.each([
    ['runtime'],
    ['runtime', 'file:///secret'],
    ['runtime', 'http://localhost', '--wait-ms=-1'],
    ['islands', '--max-eager', '3.5'],
    ['islands', '--max-js-kb='],
    ['seo', '--external'],
    ['links', '--fail-on=maybe'],
    ['audit', '--format', 'sarif'],
    ['audit', '--sitemap-origin', 'https://example.org/path'],
    ['runtime', 'https://example.org', '--json', '--format', 'github'],
    ['links', '--require-json-ld'],
    ['links', '--out-dir='],
    ['seo', '--site=wrong'],
    ['duplicates', '--fix'],
    ['dead-code', '--trace', 'bad.json']
  ])('reports invalid arguments to stderr for %s', async (...args) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    expect(await run(...args, '--json')).toBe('')
    expect(consoleError).toHaveBeenCalledOnce()
    expect(process.exitCode).toBe(1)
  })
})
