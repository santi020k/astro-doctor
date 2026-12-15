import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { getPresetRules } from '../../src/presets.js'
import { scan } from '../../src/scanner/index.js'

describe('project audits', () => {
  let testDirectory: string

  beforeEach(() => {
    testDirectory = join(tmpdir(), `astro-doctor-project-audit-${Date.now()}`)
    mkdirSync(testDirectory, { recursive: true })
  })

  afterEach(() => {
    rmSync(testDirectory, { recursive: true, force: true })
  })

  test('matches secret env names by tokens consistently with template diagnostics', async () => {
    writeFileSync(
      join(testDirectory, '.env.example'),
      [
        'PUBLIC_KEYBOARD_LAYOUT=en',
        'PUBLIC_TOKENIZER_MODE=basic',
        'PUBLIC_TURNSTILE_SITE_KEY=public',
        'PUBLIC_TURNSTILE_SECRET_KEY=value',
        'PUBLIC_TURNSTILE_SITE_KEY_TOKEN=value',
        'PUBLIC_KEY=value',
        'PUBLIC_ACCESS_TOKEN=value'
      ].join('\n')
    )
    const result = await scan({ directory: testDirectory })
    const secrets = result.diagnostics.filter(diagnostic => diagnostic.ruleId === 'astro-doctor/no-public-secret-env')

    expect(secrets).toHaveLength(4)
    expect(secrets.map(diagnostic => diagnostic.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('PUBLIC_TURNSTILE_SECRET_KEY is declared'),
        expect.stringContaining('PUBLIC_TURNSTILE_SITE_KEY_TOKEN is declared'),
        expect.stringContaining('PUBLIC_KEY is declared'),
        expect.stringContaining('PUBLIC_ACCESS_TOKEN is declared')
      ])
    )
  })

  test.each([
    ['site.ts', 'const url = import.meta.env.PUBLIC_URL'],
    ['site.js', 'const url = process.env["PUBLIC_URL"]'],
    ['site.ts', 'const { PUBLIC_URL: url } = import.meta.env'],
    ['site.astro', '---\nconst url = import.meta.env.PUBLIC_URL\n---\n<p>{url}</p>'],
    ['site.astro', '<p>{import.meta.env.PUBLIC_URL}</p>'],
    ['site.astro', '<script>console.log(import.meta.env.PUBLIC_URL)</script>']
  ])('advises on documented app reads in %s with %s', async (fileName, content) => {
    writeFileSync(join(testDirectory, '.env.example'), 'PUBLIC_URL=https://example.com')
    writeFileSync(join(testDirectory, 'astro.config.ts'), "export default { srcDir: './client' }")
    mkdirSync(join(testDirectory, 'client'))
    writeFileSync(join(testDirectory, 'client', fileName), content)
    const result = await scan({ directory: testDirectory, files: ['.env.example'] })
    expect(result.diagnostics.map(diagnostic => diagnostic.ruleId)).toContain('astro-doctor/prefer-env-schema')
  })

  test.each(['app.tsx', 'app.jsx', 'app.cjs', 'app.cts', 'app.mjs', 'app.ts', 'app.astro'])(
    'checks selected runtime reads in %s even when only the reader changed',
    async file => {
      mkdirSync(join(testDirectory, 'src'))
      const reader = join(testDirectory, 'src', file)
      writeFileSync(join(testDirectory, '.env.example'), 'PUBLIC_URL=https://example.com')
      writeFileSync(
        reader,
        file.endsWith('.astro') ? '<p>{import.meta.env.PUBLIC_URL}</p>' : 'const url = process.env.PUBLIC_URL'
      )
      writeFileSync(join(testDirectory, 'src/other.ts'), 'const url = process.env.OTHER_URL')
      const read = await scan({ directory: testDirectory, files: [reader] })
      expect(read.diagnostics.map(diagnostic => diagnostic.ruleId)).toContain('astro-doctor/prefer-env-schema')
      const unrelated = await scan({ directory: testDirectory, files: ['src/other.ts'] })
      expect(unrelated.diagnostics).toEqual([])
    }
  )

  test.each([
    ['{}', true],
    ['{ OTHER: envField.string() }', true],
    ['{ PUBLIC_URL: envField.string() }', false],
    ['{ ...external }', false],
    ['makeSchema()', false]
  ])('checks static schema coverage in %s without guessing dynamic keys', async (schema, warns) => {
    mkdirSync(join(testDirectory, 'src'))
    writeFileSync(join(testDirectory, '.env.example'), 'OTHER=example\nPUBLIC_URL=https://example.com')
    writeFileSync(join(testDirectory, 'src/app.ts'), 'const url = import.meta.env.PUBLIC_URL')
    writeFileSync(join(testDirectory, 'astro.config.ts'), `export default {env: {schema: ${schema}}}`)
    const result = await scan({ directory: testDirectory })
    expect(result.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/prefer-env-schema')).toBe(warns)
  })

  test('keeps tooling, separate bindings, declarations and unrelated reads out of env schema advice', async () => {
    writeFileSync(join(testDirectory, '.env.example'), 'PUBLIC_URL=https://example.com\nDEPLOY_TOKEN=example')
    writeFileSync(join(testDirectory, 'astro.config.ts'), 'export default { site: process.env.PUBLIC_URL }')
    mkdirSync(join(testDirectory, 'src'))
    writeFileSync(join(testDirectory, 'src/env.d.ts'), 'interface ImportMetaEnv { readonly PUBLIC_URL: string }')
    writeFileSync(join(testDirectory, 'src/worker.ts'), 'export const origin = context.env.PUBLIC_URL')
    writeFileSync(join(testDirectory, 'src/deploy.test.ts'), 'const token = process.env.DEPLOY_TOKEN')
    writeFileSync(join(testDirectory, 'src/ignored.ts'), 'const token = process.env.DEPLOY_TOKEN')
    writeFileSync(
      join(testDirectory, 'src/site.ts'),
      [
        'const mode = import.meta.env.MODE',
        'const help = "import.meta.env.PUBLIC_URL"',
        '// const token = process.env.DEPLOY_TOKEN',
        'const { PUBLIC_URL_OTHER: url } = import.meta.env'
      ].join('\n')
    )
    const result = await scan({ directory: testDirectory, ignore: ['src/ignored.ts'] })
    expect(result.diagnostics.map(diagnostic => diagnostic.ruleId)).not.toContain('astro-doctor/prefer-env-schema')
  })

  test('inherits pnpm configuration from the workspace root', async () => {
    const projectDirectory = join(testDirectory, 'apps', 'docs')

    mkdirSync(projectDirectory, { recursive: true })
    writeFileSync(
      join(testDirectory, 'package.json'),
      JSON.stringify({ name: 'workspace', packageManager: 'pnpm@10.0.0' })
    )
    writeFileSync(join(testDirectory, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n')
    writeFileSync(join(testDirectory, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n')
    writeFileSync(join(projectDirectory, 'package.json'), JSON.stringify({ name: 'docs' }))

    const scanResult = await scan({
      directory: projectDirectory,
      files: ['package.json'],
      rules: {
        'astro-doctor/prefer-pnpm': 'warn'
      }
    })

    expect(scanResult.diagnostics).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/prefer-pnpm' })])
    )
  })

  test('does not enforce pnpm unless prefer-pnpm is enabled', async () => {
    writeFileSync(
      join(testDirectory, 'package.json'),
      JSON.stringify({ name: 'npm-project', packageManager: 'npm@11.0.0' })
    )
    writeFileSync(join(testDirectory, 'package-lock.json'), '{}')

    const scanResult = await scan({
      directory: testDirectory,
      files: ['package.json', 'package-lock.json']
    })

    expect(scanResult.diagnostics).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/prefer-pnpm' })])
    )
  })

  test.each([
    { packageManager: 'npm@11.0.0', lockFileName: 'package-lock.json' },
    { packageManager: 'yarn@4.9.0', lockFileName: 'yarn.lock' },
    { packageManager: 'bun@1.2.0', lockFileName: 'bun.lock' }
  ])('reports $packageManager when prefer-pnpm is enabled', async ({ packageManager, lockFileName }) => {
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ name: 'alternate-manager', packageManager }))
    writeFileSync(join(testDirectory, lockFileName), '')

    const scanResult = await scan({
      directory: testDirectory,
      files: ['package.json', lockFileName],
      rules: {
        'astro-doctor/prefer-pnpm': 'warn'
      }
    })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/prefer-pnpm' })])
    )
  })

  test.each(['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'bun.lock', 'bun.lockb'])(
    'reports competing %s in a pnpm project',
    async lockFileName => {
      writeFileSync(
        join(testDirectory, 'package.json'),
        JSON.stringify({ name: 'pnpm-project', packageManager: 'pnpm@10.0.0' })
      )
      writeFileSync(join(testDirectory, lockFileName), '')

      const scanResult = await scan({
        directory: testDirectory,
        files: ['package.json', lockFileName],
        rules: {
          'astro-doctor/prefer-pnpm': 'warn'
        }
      })

      expect(scanResult.diagnostics).toEqual(
        expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/prefer-pnpm' })])
      )
    }
  )

  test.each(['packages:\n  - apps/*\n', "packages:\n  - tools/*\n  - '!tools/docs'\n"])(
    'does not inherit pnpm for a package excluded by workspace globs',
    async workspaceConfig => {
      const projectDirectory = join(testDirectory, 'tools', 'docs')

      mkdirSync(projectDirectory, { recursive: true })
      writeFileSync(
        join(testDirectory, 'package.json'),
        JSON.stringify({ name: 'workspace', packageManager: 'pnpm@10.0.0' })
      )
      writeFileSync(join(testDirectory, 'pnpm-workspace.yaml'), workspaceConfig)
      writeFileSync(join(projectDirectory, 'package.json'), JSON.stringify({ name: 'docs' }))

      const scanResult = await scan({
        directory: projectDirectory,
        files: ['package.json'],
        rules: {
          'astro-doctor/prefer-pnpm': 'warn'
        }
      })

      expect(scanResult.diagnostics).toEqual(
        expect.arrayContaining([expect.objectContaining({ ruleId: 'astro-doctor/prefer-pnpm' })])
      )
    }
  )

  test('reports actions without a top-level input schema', async () => {
    mkdirSync(join(testDirectory, 'src', 'actions'), { recursive: true })
    writeFileSync(
      join(testDirectory, 'src', 'actions', 'index.ts'),
      [
        "import { defineAction } from 'astro:actions'",
        "import { z } from 'astro:schema'",
        '',
        'export const server = {',
        '  unsafe: defineAction({',
        "    handler: async (input) => ({ nested: { input: 'not a schema' }, input }),",
        '  }),',
        '  safe: defineAction({',
        '    input: z.object({ name: z.string() }),',
        '    handler: async ({ name }) => ({ name }),',
        '  }),',
        '  logout: defineAction({',
        '    handler: async () => true,',
        '  }),',
        '  rawForm: defineAction({',
        "    accept: 'form',",
        '    handler: async (formData) => formData.get("name"),',
        '  }),',
        '}'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })
    const actionDiagnostics = scanResult.diagnostics.filter(
      diagnostic => diagnostic.ruleId === 'astro-doctor/require-action-input-schema'
    )

    expect(actionDiagnostics).toHaveLength(1)
    expect(actionDiagnostics[0]).toMatchObject({
      severity: 'warning',
      line: 5,
      category: 'security'
    })
  })

  test('audits a selected action file without scanning unchanged actions', async () => {
    mkdirSync(join(testDirectory, 'src', 'actions'), { recursive: true })
    writeFileSync(
      join(testDirectory, 'src', 'actions', 'changed.ts'),
      "import { defineAction as createAction } from 'astro:actions'\nexport const changed = createAction({ handler: async (input) => input })"
    )
    writeFileSync(
      join(testDirectory, 'src', 'actions', 'unchanged.ts'),
      "import { defineAction } from 'astro:actions'\nexport const unchanged = defineAction({ handler: async (input) => input })"
    )

    const scanResult = await scan({
      directory: testDirectory,
      files: ['src/actions/changed.ts']
    })

    expect(scanResult.diagnostics).toEqual([
      expect.objectContaining({
        ruleId: 'astro-doctor/require-action-input-schema',
        filePath: join(testDirectory, 'src', 'actions', 'changed.ts')
      })
    ])
  })

  test('ignores comments and unrelated config objects when checking security settings', async () => {
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      [
        'const unrelated = { checkOrigin: false, allowedDomains: [{}] }',
        'export default defineConfig({',
        '  // security: { checkOrigin: false },',
        '  security: { checkOrigin: true, allowedDomains: [{ hostname: "example.com" }] },',
        '})'
      ].join('\n')
    )

    expect((await scan({ directory: testDirectory })).diagnostics).toEqual([])
  })

  test('checks static CommonJS config exports without executing them', async () => {
    writeFileSync(
      join(testDirectory, 'astro.config.cjs'),
      [
        'throw new Error("Do not run the config")',
        'const security = { "checkOrigin": false, allowedDomains: [{ hostname: "example.com" }, {}] }',
        'module.exports = { security }'
      ].join('\n')
    )

    const result = await scan({ directory: testDirectory })

    expect(result.diagnostics).toMatchObject([
      { ruleId: 'astro-doctor/no-disabled-origin-check', line: 2 },
      { ruleId: 'astro-doctor/no-open-allowed-domains', line: 2 }
    ])
  })

  test('reports explicit insecure session cookie overrides only inside session.cookie', async () => {
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      [
        "import { defineConfig } from 'astro/config'",
        '',
        'export default defineConfig({',
        '  unrelated: { secure: false },',
        '  session: {',
        '    cookie: {',
        '      secure: false,',
        '      httpOnly: false,',
        '      sameSite: false,',
        '    },',
        '  },',
        '})'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })
    const cookieDiagnostics = scanResult.diagnostics.filter(
      diagnostic => diagnostic.ruleId === 'astro-doctor/no-insecure-session-cookie'
    )

    expect(cookieDiagnostics).toHaveLength(3)
    expect(cookieDiagnostics.map(diagnostic => diagnostic.line)).toEqual([7, 8, 9])
  })

  test('accepts secure session cookie configuration', async () => {
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      [
        "import { defineConfig } from 'astro/config'",
        '',
        'export default defineConfig({',
        '  session: {',
        '    cookie: { secure: true, httpOnly: true, sameSite: "lax" },',
        '  },',
        '})'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/no-insecure-session-cookie')
    ).toBe(false)
  })

  test('reports insecure session cookie overrides in a plain object config export', async () => {
    writeFileSync(
      join(testDirectory, 'astro.config.mjs'),
      [
        'export default {',
        '  unrelated: { secure: false },',
        '  session: {',
        '    cookie: {',
        '      secure: false,',
        '      httpOnly: false,',
        '      sameSite: false,',
        '    },',
        '  },',
        '}'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })
    const cookieDiagnostics = scanResult.diagnostics.filter(
      diagnostic => diagnostic.ruleId === 'astro-doctor/no-insecure-session-cookie'
    )

    expect(cookieDiagnostics).toHaveLength(3)
    expect(cookieDiagnostics.map(diagnostic => diagnostic.line)).toEqual([5, 6, 7])
  })

  test('accepts secure session cookie configuration in a plain object config export', async () => {
    writeFileSync(
      join(testDirectory, 'astro.config.mjs'),
      [
        'export default {',
        '  session: {',
        '    cookie: { secure: true, httpOnly: true, sameSite: "lax" },',
        '  },',
        '}'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/no-insecure-session-cookie')
    ).toBe(false)
  })

  test('reports insecure session cookie overrides in a variable-bound config export', async () => {
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      [
        'const config = {',
        '  session: {',
        '    cookie: {',
        '      secure: false,',
        '      httpOnly: false,',
        '      sameSite: false,',
        '    },',
        '  },',
        '}',
        '',
        'export default config'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })
    const cookieDiagnostics = scanResult.diagnostics.filter(
      diagnostic => diagnostic.ruleId === 'astro-doctor/no-insecure-session-cookie'
    )

    expect(cookieDiagnostics).toHaveLength(3)
    expect(cookieDiagnostics.map(diagnostic => diagnostic.line)).toEqual([4, 5, 6])
  })

  test('accepts secure session cookie configuration in a variable-bound config export', async () => {
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      [
        'const config = {',
        '  session: {',
        '    cookie: { secure: true, httpOnly: true, sameSite: "lax" },',
        '  },',
        '}',
        '',
        'export default config'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/no-insecure-session-cookie')
    ).toBe(false)
  })

  test('reports legacy Markdown options on the exported Astro 7 config at their actual keys', async () => {
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ devDependencies: { astro: '^7.0.0' } }))
    const configPath = join(testDirectory, 'astro.config.ts')

    writeFileSync(
      configPath,
      [
        'const unrelated = { markdown: { remarkPlugins: [unused] } }',
        'const config = defineConfig({',
        '  markdown: {',
        '    "remarkPlugins": [remarkToc],',
        '    rehypePlugins: [[rehypeSlug, {}]],',
        '    remarkRehype: { allowDangerousHtml: false },',
        '  },',
        '} satisfies AstroUserConfig)',
        'export default config'
      ].join('\n')
    )

    const result = await scan({ directory: testDirectory, files: [configPath] })

    expect(result.diagnostics.map(diagnostic => diagnostic.line)).toEqual([4, 5, 6])

    for (const [index, option] of ['remarkPlugins', 'rehypePlugins', 'remarkRehype'].entries()) {
      const diagnostic = result.diagnostics[index]

      expect(diagnostic).toMatchObject({
        ruleId: 'astro-doctor/no-legacy-astro-7-markdown',
        category: 'best-practices',
        filePath: configPath,
        severity: 'warning',
        column: 5
      })
      expect(diagnostic?.message).toContain(`markdown.${option}`)
    }
  })

  test.each([
    'export default { markdown: { processor: unified({ remarkPlugins: [toc] }) } }',
    'export default { markdown: { remarkPlugins: [/* empty */], rehypePlugins: [], remarkRehype: {} } }',
    'export default { integrations: [mdx({ remarkPlugins: [toc] })] }',
    'export default { markdown: { /* remarkPlugins: [toc] */ } }',
    'export default { markdown: { remarkPlugins: getPlugins(), rehypePlugins: undefined } }',
    'const clear = { remarkPlugins: [] }; export default { markdown: { remarkPlugins: [toc], ...clear } }',
    'export default { markdown: { remarkPlugins: [toc], ...getOptions() } }',
    'let plugins = [toc]; plugins = []; export default { markdown: { remarkPlugins: plugins } }',
    'const circular = { ...circular }; export default { ...circular }',
    'const remarkPlugins = []; export default { markdown: { remarkPlugins } }'
  ])('skips modern, unrelated, empty or indeterminate Markdown settings in %s', async config => {
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '7.0.0' } }))
    writeFileSync(join(testDirectory, 'astro.config.mjs'), config)

    expect((await scan({ directory: testDirectory })).diagnostics).toEqual([])
  })

  test('audits static spreads in order and ignores overridden values', async () => {
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '7.0.0' } }))
    writeFileSync(join(testDirectory, '.env.example'), 'SITE_URL=https://example.com')
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      [
        'const defaults = { env: { schema: { SITE_URL: envField.string({}) } } }',
        'const plugins = { remarkPlugins: [toc] }',
        'export default defineConfig({',
        '  ...defaults,',
        '  security: { checkOrigin: false, ...{ checkOrigin: true } },',
        '  markdown: { remarkPlugins: [], ...plugins },',
        '})'
      ].join('\n')
    )

    const result = await scan({ directory: testDirectory })

    expect(result.diagnostics).toMatchObject([{ ruleId: 'astro-doctor/no-legacy-astro-7-markdown', line: 2 }])
  })

  test('avoids guessing about an env schema or fetch entrypoint hidden by a dynamic spread', async () => {
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '7.0.0' } }))
    writeFileSync(join(testDirectory, '.env.example'), 'SITE_URL=https://example.com')
    writeFileSync(join(testDirectory, 'astro.config.ts'), 'export default { ...getDefaults() }')
    mkdirSync(join(testDirectory, 'src'))
    writeFileSync(join(testDirectory, 'src/fetch.ts'), 'export const helper = () => null')

    expect((await scan({ directory: testDirectory })).diagnostics).toEqual([])
  })

  test.each(['dependencies', 'devDependencies'])('locates the removed Astro DB package in %s', async section => {
    const manifestPath = join(testDirectory, 'package.json')
    writeFileSync(
      manifestPath,
      [
        '{',
        '  "description": "@astrojs/db",',
        '  "overrides": { "@astrojs/db": "0.1.0" },',
        `  "${section}": {`,
        '    "astro": "^7.0.0",',
        '    "@astrojs/db": "^0.1.0"',
        '  }',
        '}'
      ].join('\n')
    )

    const result = await scan({ directory: testDirectory })

    expect(result.diagnostics).toMatchObject([
      {
        ruleId: 'astro-doctor/no-removed-astro-db',
        severity: 'warning',
        category: 'best-practices',
        filePath: manifestPath,
        line: 6,
        column: 5
      }
    ])
  })

  test('limits Astro 7 audits to relevant files and respects preset and rule overrides', async () => {
    writeFileSync(
      join(testDirectory, 'package.json'),
      JSON.stringify({ dependencies: { astro: 'catalog:', '@astrojs/db': '0.1.0' } })
    )
    writeFileSync(join(testDirectory, 'pnpm-workspace.yaml'), 'catalog:\n  astro: ^7.0.0\n')
    writeFileSync(
      join(testDirectory, 'astro.config.mjs'),
      'const remarkPlugins = [toc]; export default { markdown: { remarkPlugins } }'
    )

    const unrelated = await scan({ directory: testDirectory, files: ['.env.example'] })
    const strict = await scan({ directory: testDirectory, files: ['package.json'], rules: getPresetRules('strict') })
    const disabled = await scan({
      directory: testDirectory,
      rules: { 'astro-doctor/no-legacy-astro-7-markdown': 'off', 'astro-doctor/no-removed-astro-db': 'off' }
    })

    expect(unrelated.diagnostics).toEqual([])
    expect(strict.errorCount).toBe(2)
    expect(disabled.diagnostics).toEqual([])
  })

  test('ignores indirect references to Astro DB on Astro 7', async () => {
    writeFileSync(
      join(testDirectory, 'package.json'),
      JSON.stringify({ dependencies: { astro: '^7.0.0' }, overrides: { '@astrojs/db': '0.1.0' } })
    )

    expect((await scan({ directory: testDirectory })).diagnostics).toEqual([])
  })

  test('looks for content entries before requiring collection config', async () => {
    const nested = join(testDirectory, 'src/content/sections')
    mkdirSync(nested, { recursive: true })
    writeFileSync(join(nested, 'intro.ts'), 'export const intro = "Hello"')
    writeFileSync(join(nested, 'intro.test.ts'), 'export {}')
    expect((await scan({ directory: testDirectory })).diagnostics).toEqual([])
    writeFileSync(join(nested, 'intro.mdx'), '# Hello')
    expect((await scan({ directory: testDirectory })).diagnostics).toMatchObject([
      { ruleId: 'astro-doctor/require-content-config' }
    ])
  })

  test('recognizes content.config.mts', async () => {
    mkdirSync(join(testDirectory, 'src/content'), { recursive: true })
    writeFileSync(join(testDirectory, 'src/content/post.md'), '# Post')
    writeFileSync(join(testDirectory, 'src/content.config.mts'), 'export const collections = {}')

    expect((await scan({ directory: testDirectory })).diagnostics).toEqual([])
  })

  test('reports Astro 7 experimental flags that moved or were removed', async () => {
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      [
        "import { defineConfig, memoryCache } from 'astro/config'",
        '',
        'export default defineConfig({',
        '  experimental: {',
        '    advancedRouting: true,',
        '    cache: { provider: memoryCache() },',
        "    logger: { level: 'info' },",
        '    queuedRendering: true,',
        '    routeRules: {},',
        '    rustCompiler: true,',
        '  },',
        '})'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })
    const migrationDiagnostics = scanResult.diagnostics.filter(
      diagnostic => diagnostic.ruleId === 'astro-doctor/no-legacy-astro-7-experimental-flags'
    )

    expect(migrationDiagnostics).toHaveLength(6)
    expect(migrationDiagnostics.map(diagnostic => diagnostic.line)).toEqual([5, 6, 7, 8, 9, 10])
    expect(migrationDiagnostics.map(diagnostic => diagnostic.message)).toEqual([
      expect.stringContaining('advancedRouting'),
      expect.stringContaining('top-level cache'),
      expect.stringContaining('top-level logger'),
      expect.stringContaining('queuedRendering'),
      expect.stringContaining('top-level routeRules'),
      expect.stringContaining('rustCompiler')
    ])
  })

  test('reports Astro 7 migration flags in a plain object config', async () => {
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      'export default { "experimental": { "advancedRouting": true } }'
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/no-legacy-astro-7-experimental-flags'
        })
      ])
    )
  })

  test('audits unchanged migration files when only the Astro 7 dependency is selected', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      'export default defineConfig({ experimental: { advancedRouting: true } })'
    )
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({
      directory: testDirectory,
      files: ['package.json']
    })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/no-legacy-astro-7-experimental-flags'
        }),
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export'
        })
      ])
    )
  })

  test('resolves the Astro version from the default pnpm catalog', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: 'catalog:' } }))
    writeFileSync(join(testDirectory, 'pnpm-workspace.yaml'), 'catalog:\n  astro: ^7.3.5\n')
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export'
        })
      ])
    )
  })

  test('accepts stable Astro 7 configuration fields', async () => {
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      [
        "import { defineConfig, memoryCache } from 'astro/config'",
        '',
        'export default defineConfig({',
        '  cache: { provider: memoryCache() },',
        "  fetchFile: 'handler',",
        "  logger: { level: 'info' },",
        '  routeRules: {},',
        '})'
      ].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(
        diagnostic => diagnostic.ruleId === 'astro-doctor/no-legacy-astro-7-experimental-flags'
      )
    ).toBe(false)
  })

  test('reports an Astro 7 fetch entrypoint without a default export', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'src', 'fetch.ts'),
      'export const fetchJson = async (url: string) => fetch(url).then(response => response.json())\n'
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export',
          filePath: join(testDirectory, 'src', 'fetch.ts'),
          line: 1,
          category: 'best-practices'
        })
      ])
    )
  })

  test('reports the explicitly configured default Astro 7 fetch entrypoint', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(join(testDirectory, 'astro.config.ts'), "export default defineConfig({ fetchFile: 'fetch' })")
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export',
          filePath: join(testDirectory, 'src', 'fetch.ts')
        })
      ])
    )
  })

  test('reports a configured Astro 7 fetch entrypoint inside a custom source directory', async () => {
    mkdirSync(join(testDirectory, 'source', 'server'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      ['export default defineConfig({', "  srcDir: './source',", "  fetchFile: 'server/handler',", '})'].join('\n')
    )
    writeFileSync(join(testDirectory, 'source', 'server', 'handler.mts'), 'export const fetchJson = () => null')

    const scanResult = await scan({
      directory: testDirectory,
      files: ['source/server/handler.mts']
    })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export',
          filePath: join(testDirectory, 'source', 'server', 'handler.mts')
        })
      ])
    )
  })

  test.each([
    'export default { async fetch(request: Request) { return new Response(request.url) } }',
    'const app = { fetch: (request: Request) => new Response(request.url) }\nexport default app',
    'const app = { fetch: (request: Request) => new Response(request.url) }\nexport { app as default }',
    'const type = { fetch: (request: Request) => new Response(request.url) }\nexport { type as default }'
  ])('accepts an Astro 7 fetch entrypoint with a default export', async fetchFileContent => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), fetchFileContent)

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/require-fetch-default-export')
    ).toBe(false)
  })

  test.each([
    'export type { Handler as default }',
    'export { type Handler as default }',
    'export default interface Handler { fetch(request: Request): Response }',
    'export default declare class Handler {}'
  ])('reports a type-only default export in an Astro 7 fetch entrypoint', async fetchFileContent => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), fetchFileContent)

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export'
        })
      ])
    )
  })

  test('accepts a disabled fetch entrypoint in a plain object config', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(join(testDirectory, 'astro.config.ts'), 'export default { "fetchFile": null }')
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/require-fetch-default-export')
    ).toBe(false)
  })

  test('accepts comments between a fetch configuration key and colon', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(join(testDirectory, 'astro.config.ts'), 'export default { fetchFile /* disabled */: null }')
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/require-fetch-default-export')
    ).toBe(false)
  })

  test('accepts a utility named src/fetch.ts when Astro routing entrypoints are disabled', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      "import { defineConfig } from 'astro/config'\nexport default defineConfig({ fetchFile: null })\n"
    )
    writeFileSync(
      join(testDirectory, 'src', 'fetch.ts'),
      'export const fetchJson = async (url: string) => fetch(url).then(response => response.json())\n'
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/require-fetch-default-export')
    ).toBe(false)
  })

  test('accepts a disabled fetch entrypoint from an identifier-backed config', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      [
        "import { defineConfig } from 'astro/config'",
        'const config = defineConfig({ fetchFile: null })',
        'export default config'
      ].join('\n')
    )
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/require-fetch-default-export')
    ).toBe(false)
  })

  test('does not assume a default fetch entrypoint for shorthand configuration', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      ['const fetchFile = null', 'export default defineConfig({ fetchFile })'].join('\n')
    )
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/require-fetch-default-export')
    ).toBe(false)
  })

  test('does not assume a default fetch entrypoint when configuration is spread', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      ['const options = { fetchFile: null }', 'export default defineConfig({ ...options })'].join('\n')
    )
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/require-fetch-default-export')
    ).toBe(false)
  })

  test('reports shorthand Astro 7 experimental flags', async () => {
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      ['const advancedRouting = true', 'export default defineConfig({ experimental: { advancedRouting } })'].join('\n')
    )

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/no-legacy-astro-7-experimental-flags'
        })
      ])
    )
  })

  test('reports a fetch entrypoint whose regex literal contains export syntax', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const exportPattern = /export default /u')

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export'
        })
      ])
    )
  })

  test('reports a fetch entrypoint whose regex contains an export boundary', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '^7.0.0' } }))
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const exportPattern = /} export default /')

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export'
        })
      ])
    )
  })

  test('does not apply Astro 7 migration audits to Astro 6 projects', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(
      join(testDirectory, 'package.json'),
      JSON.stringify({ dependencies: { astro: '^6.4.0', '@astrojs/db': '^0.1.0' } })
    )
    writeFileSync(
      join(testDirectory, 'astro.config.ts'),
      'export default defineConfig({ experimental: { advancedRouting: true }, markdown: { remarkPlugins: [toc] } })'
    )
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({ directory: testDirectory })
    const astro7MigrationRuleIds = [
      'astro-doctor/no-legacy-astro-7-experimental-flags',
      'astro-doctor/no-legacy-astro-7-markdown',
      'astro-doctor/no-removed-astro-db',
      'astro-doctor/require-fetch-default-export'
    ]

    expect(scanResult.diagnostics.some(diagnostic => astro7MigrationRuleIds.includes(diagnostic.ruleId))).toBe(false)
  })

  test('does not apply Astro 7 migration audits to a bounded Astro 6 range', async () => {
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '>=6 <7' } }))
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({ directory: testDirectory })

    expect(
      scanResult.diagnostics.some(diagnostic => diagnostic.ruleId === 'astro-doctor/require-fetch-default-export')
    ).toBe(false)
  })

  test('uses the installed Astro version for a broad declared range', async () => {
    mkdirSync(join(testDirectory, 'node_modules', 'astro'), { recursive: true })
    mkdirSync(join(testDirectory, 'src'), { recursive: true })
    writeFileSync(join(testDirectory, 'package.json'), JSON.stringify({ dependencies: { astro: '>=6' } }))
    writeFileSync(join(testDirectory, 'node_modules', 'astro', 'package.json'), JSON.stringify({ version: '7.3.5' }))
    writeFileSync(join(testDirectory, 'src', 'fetch.ts'), 'export const fetchJson = () => null')

    const scanResult = await scan({ directory: testDirectory })

    expect(scanResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/require-fetch-default-export'
        })
      ])
    )
  })

  test.each([
    { openTag: '<script>', closeTag: '</script>' },
    { openTag: '<script type="module">', closeTag: '</script>' }
  ])('audits DOMContentLoaded usage with $openTag across a ClientRouter project', async ({ openTag, closeTag }) => {
    mkdirSync(join(testDirectory, 'src', 'components'), { recursive: true })
    mkdirSync(join(testDirectory, 'src', 'layouts'), { recursive: true })
    writeFileSync(
      join(testDirectory, 'src', 'layouts', 'layout.astro'),
      ['---', "import { ClientRouter } from 'astro:transitions'", '---', '<ClientRouter />', '<slot />'].join('\n')
    )
    writeFileSync(
      join(testDirectory, 'src', 'components', 'menu.astro'),
      [
        '<button id="menu">Menu</button>',
        openTag,
        "  document.addEventListener('DOMContentLoaded', () => {})",
        closeTag
      ].join('\n')
    )

    const recommendedResult = await scan({ directory: testDirectory })
    const strictResult = await scan({
      directory: testDirectory,
      rules: getPresetRules('strict')
    })

    expect(
      recommendedResult.diagnostics.some(
        diagnostic => diagnostic.ruleId === 'astro-doctor/require-client-router-script-lifecycle'
      )
    ).toBe(false)
    expect(strictResult.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'astro-doctor/require-client-router-script-lifecycle',
          filePath: join(testDirectory, 'src', 'components', 'menu.astro'),
          line: 3,
          severity: 'error',
          category: 'best-practices'
        })
      ])
    )
  })

  test('accepts astro:page-load initialization in a ClientRouter project', async () => {
    writeFileSync(
      join(testDirectory, 'layout.astro'),
      [
        '---',
        "import { ClientRouter } from 'astro:transitions'",
        '---',
        '<ClientRouter />',
        '<script>',
        "  document.addEventListener('astro:page-load', () => {})",
        '</script>'
      ].join('\n')
    )

    const scanResult = await scan({
      directory: testDirectory,
      rules: getPresetRules('strict')
    })

    expect(
      scanResult.diagnostics.some(
        diagnostic => diagnostic.ruleId === 'astro-doctor/require-client-router-script-lifecycle'
      )
    ).toBe(false)
  })
})
