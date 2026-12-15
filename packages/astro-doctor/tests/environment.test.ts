import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { runCli } from '../src/cli.js'

describe('env', () => {
  let directory: string

  const writeManifest = (folder: string, manifest: object) => {
    const path = join(directory, folder)

    mkdirSync(path, { recursive: true })
    writeFileSync(join(path, 'package.json'), JSON.stringify(manifest))
  }

  const checkEnvironment = async (): Promise<unknown> => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['env', '--dir', directory, '--json'])

    expect(consoleLog).toHaveBeenCalledTimes(1)

    return JSON.parse(consoleLog.mock.calls[0]?.join('') ?? '')
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'astro-doctor-env-'))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
    rmSync(directory, { recursive: true, force: true })
  })

  test('checks installed engine and peer ranges offline without loading project code or printing secrets', async () => {
    const dependencies = { astro: '^7', '@example/renderer': 'latest', unrelated: 'latest' }

    writeManifest('.', { dependencies, engines: { node: '>=18' }, secret: 'private-value' })
    writeManifest('node_modules/astro', { version: '7.2.0', engines: { node: '>=20' } })
    writeManifest('node_modules/@example/renderer', {
      version: '1.0.0',
      exports: {},
      peerDependencies: { astro: '^6 || ^7' }
    })
    writeManifest('node_modules/unrelated', { peerDependencies: { react: '^19' } })
    writeFileSync(join(directory, 'doctor.config.js'), 'throw new Error("unexpected config load")')
    writeFileSync(join(directory, 'astro.config.mjs'), 'throw new Error("unexpected config load")')

    const report = await checkEnvironment()

    expect(report).toMatchObject({
      nodeVersion: process.versions.node,
      projects: [
        {
          directory: '.',
          astroVersion: '7.2.0',
          checks: [
            { kind: 'node', source: 'project', status: 'pass', required: '>=18' },
            { kind: 'astro', source: 'project', status: 'pass', required: '^7' },
            { kind: 'node', source: 'astro', status: 'pass', required: '>=20' },
            { kind: 'peer', source: '@example/renderer', status: 'pass', required: '^6 || ^7' }
          ]
        }
      ]
    })
    expect(JSON.stringify(report)).not.toContain('private-value')
    expect(report).not.toHaveProperty('score')
    expect(process.exitCode).toBeUndefined()
  })

  test('reports every mismatch and fails even when other checks pass', async () => {
    writeManifest('.', { devDependencies: { astro: '^6', 'third-party': '1' }, engines: { node: '<10' } })
    writeManifest('node_modules/astro', { version: '7.0.0', engines: { node: '>=100' } })
    writeManifest('node_modules/third-party', { version: '1.1.0', peerDependencies: { astro: '^6' } })

    const report = await checkEnvironment()

    expect(report).toMatchObject({
      projects: [
        {
          checks: [
            { kind: 'node', source: 'project', status: 'fail', actual: process.versions.node },
            { kind: 'astro', status: 'fail', actual: '7.0.0', required: '^6' },
            { kind: 'node', source: 'astro', status: 'fail', required: '>=100' },
            {
              kind: 'peer',
              source: 'third-party',
              status: 'fail',
              required: '^6'
            }
          ]
        }
      ]
    })
    expect(report).toHaveProperty('projects.0.checks.3.message', expect.stringContaining('third-party'))
    expect(process.exitCode).toBe(1)
  })

  test('uses pnpm catalogs and the nearest installed packages for each workspace app', async () => {
    writeFileSync(
      join(directory, 'pnpm-workspace.yaml'),
      [
        'packages:',
        '  - apps/*',
        '  - "!apps/ignored"',
        'catalog:',
        '  astro: ^7',
        'catalogs:',
        '  legacy:',
        '    astro: ^6'
      ].join('\n')
    )
    writeManifest('apps/site', { dependencies: { astro: 'catalog:', integration: '1' } })
    writeManifest('apps/legacy', { dependencies: { astro: 'catalog:legacy', integration: '1' } })
    writeManifest('apps/ignored', { dependencies: { astro: '^5' } })
    writeManifest('apps/tools', { devDependencies: { typescript: '*' } })
    writeManifest('node_modules/astro', { version: '7.2.0', engines: { node: '>=20' } })
    writeManifest('node_modules/integration', { peerDependencies: { astro: '^7' } })
    writeManifest('apps/legacy/node_modules/astro', { version: '6.1.0', engines: { node: '>=18' } })

    expect(await checkEnvironment()).toMatchObject({
      projects: [
        {
          directory: 'apps/legacy',
          astroVersion: '6.1.0',
          checks: [{ required: '^6', status: 'pass' }, { status: 'pass' }, { status: 'fail' }]
        },
        {
          directory: 'apps/site',
          astroVersion: '7.2.0',
          checks: [{ required: '^7', status: 'pass' }, { status: 'pass' }, { status: 'pass' }]
        }
      ]
    })
    expect(process.exitCode).toBe(1)
  })

  test('marks unknown ranges and unavailable dependencies as skipped and never echoes a dependency URL', async () => {
    writeManifest('.', { dependencies: { astro: 'https://private-value@example.org', optional: 'latest' } })
    writeManifest('node_modules/astro', { version: '7.0.0', engines: { node: 'unsupported' } })

    const report = await checkEnvironment()

    expect(report).toMatchObject({
      projects: [
        {
          checks: [
            { kind: 'astro', status: 'skip' },
            { kind: 'node', status: 'skip' },
            { source: 'optional', status: 'skip' }
          ]
        }
      ]
    })
    expect(JSON.stringify(report)).not.toContain('private-value')
    expect(process.exitCode).toBeUndefined()
  })

  test('fails with a useful error when Astro has not been installed', async () => {
    writeManifest('.', { dependencies: { astro: '^7.0.0' } })
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(vi.fn())

    await runCli(['env', '-d', directory, '--no-telemetry'])

    expect(consoleLog).toHaveBeenCalledWith(expect.stringContaining('Install'))
    expect(process.exitCode).toBe(1)
  })

  test('fails on unreadable or missing project manifests', async () => {
    writeFileSync(join(directory, 'package.json'), 'not valid JSON')

    const report = await checkEnvironment()

    expect(report).toMatchObject({
      projects: [
        {
          directory: '.',
          checks: [{ kind: 'manifest', status: 'fail' }]
        }
      ]
    })
    expect(report).toHaveProperty('projects.0.checks.0.message', expect.stringContaining('package.json'))
    expect(process.exitCode).toBe(1)
  })

  test('rejects unsupported flags', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn())

    await runCli(['env', '--fix'])

    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('--fix'))
    expect(process.exitCode).toBe(1)
  })
})
