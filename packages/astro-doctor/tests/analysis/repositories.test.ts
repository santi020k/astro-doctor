import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { analyzeRepositories, formatRepositories } from '../../src/analysis/repositories.js'

describe('repository inventory', () => {
  let parent: string
  const write = (file: string, content: string) => {
    const path = join(parent, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'astro-doctor-repos-'))
    write('site/.git/HEAD', '')
    write(
      'site/package.json',
      JSON.stringify({
        name: 'root',
        devDependencies: { astro: '^7', '@santi020k/astro-doctor': 'catalog:', '@santi020k/pawl': '^1' },
        scripts: { doctor: 'astro-doctor --fail-on warning --threshold=100 --preset ci' }
      })
    )
    write('site/pnpm-workspace.yaml', 'packages: [".", "apps/*"]\ncatalog:\n  "@santi020k/astro-doctor": "^1.7.0"\n')
    write(
      'site/.github/workflows/check.yml',
      'jobs:\n  check:\n    steps:\n      - uses: santi020k/astro-doctor@v1\n        with:\n          fail-on: warning\n          diff-only: true\n'
    )
    write('site/node_modules/@santi020k/astro-doctor/package.json', '{"version":"1.7.2"}')
    write('site/astro.config.ts', "throw Error('must never run'); export default {outDir:'./.generated'}")
    write('site/doctor.config.mjs', "throw Error('must never run')")
    write('site/src/pages/index.astro', '<img src="/logo.png" />')
    write('site/.generated/index.html', '<!doctype html>')
    write('site/apps/child/package.json', '{"dependencies":{"astro":"7"}}')
    write('site/apps/child/src/pages/index.astro', '<p>hello</p>')
    write('site/apps/empty/package.json', '{"dependencies":{"astro":"7"},"scripts":{"build":"astro build"}}')
    write('site/apps/card/package.json', '{"dependencies":{"astro":"7"}}')
    write('site/apps/card/src/Card.astro', '<div>Card</div>')
    write('site/apps/helper/package.json', '{"devDependencies":{"astro":"7"}}')
  })
  afterEach(() => {
    rmSync(parent, { recursive: true, force: true })
  })

  test('finds Git projects once with tool versions, CI gates, and build state', async () => {
    write('other/package.json', '{"dependencies":{"astro":"7"}}')
    write('worktree/.git', 'gitdir: ../site/.git/worktrees/example')
    write('site/.git/worktrees/example/commondir', '../..\n')
    write('worktree/package.json', '{"dependencies":{"astro":"7"}}')
    symlinkSync(join(parent, 'site'), join(parent, 'alias'))
    const report = await analyzeRepositories(parent)
    expect(report.repositories).toHaveLength(1)
    expect(report.projects).toHaveLength(5)
    expect(report.projects[0]).toMatchObject({
      directory: 'site',
      kind: 'app',
      astroFiles: 1,
      build: 'ready',
      outDir: '.generated',
      tools: { cli: { declared: '^1.7.0', installed: '1.7.2' } },
      scripts: [{ failOn: 'warning', threshold: '100', preset: 'ci' }]
    })
    expect(report.repositories[0]?.actions).toMatchObject([{ version: 'v1', failOn: 'warning', diffOnly: true }])
    expect(report.projects.map(project => project.kind)).toEqual(['app', 'library', 'app', 'empty', 'dependency'])
    expect(report.issues.map(issue => issue.code).sort()).toEqual(['empty-app', 'missing-build'])
    expect(formatRepositories(report)).toContain('site/apps/child')
  })
  test('optional recommended scan preserves existing caches and ignores nested projects', async () => {
    write('site/.astro-doctor/cache', 'keep')
    const result = await analyzeRepositories(join(parent, 'site'), true)
    expect(result.projects[0]).toMatchObject({ directory: '.', scan: { rules: { 'astro-doctor/no-missing-alt': 1 } } })
    expect(result.projects.find(project => project.directory === 'apps/child')?.scan?.rules).toEqual({})
    expect(result.projects.find(project => project.directory === 'apps/card')?.scan).toBeUndefined()
    expect(readFileSync(join(parent, 'site/.astro-doctor/cache'), 'utf8')).toBe('keep')
  })

  test('includes component libraries only on request and checks their templates without app audits', async () => {
    write('site/doctor.config.mjs', 'export default {}')
    write('site/apps/card/doctor.config.json', '{"rules":{"astro-doctor/no-set-html":"off"}}')
    write('site/apps/card/.astro-doctor/cache', 'keep')
    write('site/apps/card/.env.example', 'PUBLIC_TOKEN=example')
    write('site/apps/card/src/Card.astro', '<div set:html={body} />')
    write('site/apps/icons/package.json', '{"peerDependencies":{"astro":"^7"}}')
    write('site/apps/icons/Icon.astro', '<img src="/icon.png" />')

    const appsOnly = await analyzeRepositories(parent, true)
    expect(appsOnly.projects[0]?.astroFiles).toBe(1)
    expect(appsOnly.projects.find(project => project.directory === 'site/apps/icons')).toMatchObject({
      kind: 'library',
      astroFiles: 1
    })
    expect(appsOnly.issues.some(issue => issue.filePath.includes('apps/icons/'))).toBe(false)

    const report = await analyzeRepositories(parent, true, true)
    const library = report.projects.find(project => project.directory === 'site/apps/card')
    expect(library).toMatchObject({
      kind: 'library',
      build: 'not-applicable',
      astroFiles: 1,
      scan: {
        scope: 'templates',
        rules: { 'astro-doctor/no-set-html': 1 },
        configuredOff: { 'astro-doctor/no-set-html': 1 },
        errors: 0,
        warnings: 1
      }
    })
    expect(report.projects.find(project => project.directory === 'site/apps/icons')).toMatchObject({
      kind: 'library',
      tools: { astro: { declared: '^7' } },
      scan: { scope: 'templates', rules: { 'astro-doctor/no-missing-alt': 1 } }
    })
    expect(report.projects[0]).toMatchObject({ astroFiles: 1, scan: { scope: 'project' } })
    expect(report.projects.find(project => project.kind === 'dependency')?.scan).toBeUndefined()
    expect(report.projects.find(project => project.kind === 'empty')?.scan).toBeUndefined()
    expect(report.issues.filter(issue => issue.code === 'missing-build')).toHaveLength(1)
    expect(report.issues.filter(issue => issue.code === 'astro-doctor/no-set-html')).toMatchObject([
      { filePath: 'site/apps/card/src/Card.astro', configuredOff: 'site/apps/card/doctor.config.json' }
    ])
    expect(readFileSync(join(parent, 'site/apps/card/.astro-doctor/cache'), 'utf8')).toBe('keep')
    expect(formatRepositories(report)).toContain('site/apps/card · library · 1 template\n')
    expect(formatRepositories(report)).toContain('Template checks · ')
  })
  test('finds manifest-only apps even when sparse checkout omits the workspace file', async () => {
    write('sparse/.git/HEAD', '')
    write(
      'sparse/apps/website/package.json',
      '{"scripts":{"build":"astro build"},"devDependencies":{"astro":"catalog:"}}'
    )
    const report = await analyzeRepositories(parent)
    expect(report.projects).toContainEqual(expect.objectContaining({ directory: 'sparse/apps/website', kind: 'empty' }))
  })

  test.each(['pnpm', 'npm'])('separates standalone examples and respects %s workspace exclusions', async manager => {
    write('tools/.git/HEAD', '')
    const patterns = ['apps/*', '!examples/excluded', '!examples/private/**', '!examples/*/fixtures']
    write(
      'tools/package.json',
      JSON.stringify({
        devDependencies: { astro: '^7' },
        scripts: {
          build: 'pnpm --filter docs exec astro build',
          dev: 'cd apps/docs && astro dev',
          preview: 'pnpm -C apps/docs exec astro preview'
        },
        workspaces: manager === 'npm' ? patterns : undefined
      })
    )
    if (manager === 'pnpm') write('tools/pnpm-workspace.yaml', `packages: ${JSON.stringify(patterns)}\n`)
    for (const example of ['starter', 'excluded', 'private/app', 'node_modules/copy']) {
      write(`tools/examples/${example}/package.json`, '{"dependencies":{"astro":"7"}}')
      write(`tools/examples/${example}/astro.config.ts`, 'export default {}')
      write(`tools/examples/${example}/src/pages/index.astro`, '<p>hello</p>')
    }
    write('tools/examples/starter/fixtures/ignored.astro', '<div set:html={sample} />')
    symlinkSync(join(parent, 'tools/examples/starter'), join(parent, 'tools/examples/alias'))
    const report = await analyzeRepositories(parent, true)
    expect(report.projects.filter(project => project.repository === 'tools')).toMatchObject([
      { directory: 'tools', kind: 'dependency', astroFiles: 0 },
      { directory: 'tools/examples/starter', kind: 'app', astroFiles: 1 }
    ])
  })

  test('keeps recommended locations and groups repeated diagnostics with literal exceptions', async () => {
    write(
      'site/doctor.config.mjs',
      `// No execution required
      export default {
        overrides: [
          { files: ['src/pages/internal/**/*.astro'], rules: { 'astro-doctor/no-set-html': 'off' } },
          { files: ['**/keep.astro'], rules: { 'astro-doctor/no-set-html': 'warn' } }
        ]
      }`
    )
    for (const file of ['keep', 'other', 'nested/example']) {
      write(`site/src/pages/internal/${file}.astro`, '<div set:html={body} />')
    }
    const report = await analyzeRepositories(parent, true)
    const scan = report.projects[0]?.scan
    expect(scan?.rules['astro-doctor/no-set-html']).toBe(3)
    expect(scan?.groups).toContainEqual({
      ruleId: 'astro-doctor/no-set-html',
      directory: 'src/pages/internal',
      count: 3
    })
    const html = report.issues.filter(issue => issue.code === 'astro-doctor/no-set-html')
    expect(html).toHaveLength(3)
    expect(html.filter(issue => issue.configuredOff === 'site/doctor.config.mjs')).toHaveLength(2)
    expect(html.find(issue => issue.filePath.endsWith('keep.astro'))?.configuredOff).toBeUndefined()
    const formatted = formatRepositories(report)
    expect(formatted).toContain('astro-doctor/no-set-html × 3 · 2 configured off')
    expect(formatted).toContain('src/pages/internal × 3')
  })

  test('layers project rules and overrides without importing dynamic configs', async () => {
    write('site/doctor.config.mjs', "export default { rules: { 'astro-doctor/no-set-html': 'off' } }")
    write(
      'site/apps/child/doctor.config.jsonc',
      `{
      // Only disable one file here.
      "rules": { "astro-doctor/no-set-html": "warn" },
      "overrides": [{ "files": ["src/pages/first.astro"], "rules": { "astro-doctor/no-set-html": "off" } }]
    }`
    )
    write('site/apps/child/src/pages/first.astro', '<div set:html={body} />')
    write('site/apps/child/src/pages/second.astro', '<div set:html={body} />')
    const report = await analyzeRepositories(parent, true)
    const html = report.issues.filter(issue => issue.code === 'astro-doctor/no-set-html')
    expect(html.find(issue => issue.filePath.endsWith('first.astro'))?.configuredOff).toBe(
      'site/apps/child/doctor.config.jsonc'
    )
    expect(html.find(issue => issue.filePath.endsWith('second.astro'))?.configuredOff).toBeUndefined()
    write('site/apps/child/doctor.config.ts', 'throw Error("do not execute"); export default getConfig()')
    const dynamic = await analyzeRepositories(parent, true)
    expect(dynamic.issues.some(issue => issue.configuredOff)).toBe(false)
    expect(dynamic.issues.some(issue => issue.code === 'project-scan-failed')).toBe(false)
  })

  test('keeps the project and other findings when a template fails to parse', async () => {
    write('site/src/pages/broken.astro', '---\nconst invalid =\n---\n<p>Hello</p>')
    const report = await analyzeRepositories(parent, true)
    expect(report.projects[0]?.scan?.rules).toMatchObject({
      'astro-doctor/parse-error': 1,
      'astro-doctor/no-missing-alt': 1
    })
    expect(report.issues).toContainEqual(
      expect.objectContaining({
        code: 'astro-doctor/parse-error',
        filePath: 'site/src/pages/broken.astro',
        severity: 'error'
      })
    )
  })

  test('keeps invalid sites in the inventory and identifies the config file', async () => {
    write('site/apps/child/astro.config.ts', "export default {site:'invalid'}")
    const result = await analyzeRepositories(parent)
    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: 'invalid-site', severity: 'error', filePath: 'site/apps/child/astro.config.ts' })
    )
    expect(result.projects.find(project => project.directory === 'site/apps/child')?.build).toBe('missing')
    expect(result.projects[0]?.build).toBe('ready')
    expect(formatRepositories(result)).not.toContain('--site')
  })

  test('scans source and resolves custom output even when a static site URL is invalid', async () => {
    write(
      'site/apps/child/astro.config.ts',
      [
        "import sitemap from '@astrojs/sitemap'",
        "export default { site: 'invalid', outDir: './public-build', integrations: [sitemap()] }"
      ].join('\n')
    )
    write('site/apps/child/public-build/index.html', '<!doctype html>')
    write('site/apps/child/src/pages/index.astro', '<img src="/image.png" />')

    const result = await analyzeRepositories(parent, true)
    expect(result.projects.find(project => project.directory === 'site/apps/child')).toMatchObject({
      build: 'ready',
      outDir: 'public-build',
      scan: {
        rules: {
          'astro-doctor/require-sitemap-site': 1,
          'astro-doctor/no-missing-alt': 1,
          'astro-doctor/use-astro-image': 1
        }
      }
    })
    expect(result.issues.some(issue => issue.code === 'project-audit-failed')).toBe(false)
  })
})
