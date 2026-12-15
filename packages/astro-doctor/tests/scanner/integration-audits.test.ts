import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { getPresetRules } from '../../src/presets.js'
import { scan } from '../../src/scanner/index.js'
import { isProjectAuditDiscoveryPath } from '../../src/scanner/project-audit.js'

const SITEMAP_RULE = 'astro-doctor/require-sitemap-site'
const ADAPTER_RULE = 'astro-doctor/require-server-adapter'
const SITEMAP_IMPORT = "import map from '@astrojs/sitemap'"
const CONFIG_FILE = 'astro.config.ts'
const STRICT_RULES = getPresetRules('strict')

describe('integration audits', () => {
  let directory: string

  const write = (name: string, content: string): string => {
    const filePath = join(directory, name)

    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(filePath, content)

    return filePath
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'astro-doctor-integrations-'))
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  test('discovers app sources only when documented keys need schema coverage', () => {
    write(CONFIG_FILE, "export default { srcDir: './client' }")
    const reader = write('client/app.tsx', 'export const url = import.meta.env.PUBLIC_URL')
    expect(isProjectAuditDiscoveryPath(directory, reader)).toBe(false)

    write('.env.example', 'PUBLIC_URL=https://example.com')
    expect(isProjectAuditDiscoveryPath(directory, reader)).toBe(true)
    expect(isProjectAuditDiscoveryPath(directory, reader, ['client/**'])).toBe(false)
    for (const file of ['src/app.ts', 'client/app.spec.ts', 'client/tests/app.js', 'client/env.d.ts']) {
      expect(isProjectAuditDiscoveryPath(directory, write(file, ''))).toBe(false)
    }

    write(CONFIG_FILE, "export default { srcDir: './client', env: { schema: { PUBLIC_URL: envField.string() } } }")
    expect(isProjectAuditDiscoveryPath(directory, reader)).toBe(false)
  })

  test('applies full-scan exclusions to selected actions', async () => {
    const action =
      "import { defineAction } from 'astro:actions'\nexport const save = defineAction({ handler: input => input })"
    const filePath = write('src/actions/save.ts', action)
    const files = [
      filePath,
      write('src/actions/generated/save.ts', action),
      write('src/actions/dist/save.ts', action),
      write('src/actions/.hidden.ts', action)
    ]
    const options = { directory, ignore: ['src/actions/generated/**'] }
    const full = await scan(options)
    const selected = await scan({ ...options, files })

    expect(full.diagnostics).toMatchObject([{ filePath, ruleId: 'astro-doctor/require-action-input-schema' }])
    expect(selected.diagnostics).toEqual(full.diagnostics)
  })

  test('reports an active sitemap integration once at its first call when site is missing', async () => {
    const filePath = write(
      CONFIG_FILE,
      [
        SITEMAP_IMPORT,
        'const unused = { site: "https://elsewhere.com" }',
        'const integrations = [',
        '  map({ filter: keepPage }), map()',
        ']',
        'export default defineConfig({ integrations })'
      ].join('\n')
    )

    const result = await scan({ directory, files: [CONFIG_FILE] })

    expect(result.diagnostics).toMatchObject([
      { filePath, line: 4, column: 3, ruleId: SITEMAP_RULE, severity: 'warning', category: 'best-practices' }
    ])
    expect(result.diagnostics[0]?.message).toContain('site')
  })

  test.each([
    "''",
    "'relative'",
    "'ftp://host.com'",
    "'https:/host.com'",
    "'https://'",
    "'https://bad host.com'",
    'null',
    'false'
  ])('reports invalid static site %s at the effective property', async site => {
    write(
      CONFIG_FILE,
      [
        "import { default as sitemap } from '@astrojs/sitemap'",
        'const integration = sitemap()',
        `const overrides = { site: ${site} }`,
        'export default { site: "https://example.com", integrations: [integration], ...overrides }'
      ].join('\n')
    )

    const result = await scan({ directory, rules: STRICT_RULES })

    expect(result.diagnostics).toMatchObject([{ ruleId: SITEMAP_RULE, line: 3, column: 21, severity: 'error' }])
  })

  test.each([
    "site: 'https://example.com/docs', integrations: [map()]",
    'site: `http://localhost:4321`, integrations: [map()]',
    'site: import.meta.env.SITE, integrations: [map()]',
    'site: siteFromConfig, integrations: [map()]',
    'integrations: [map()], ...dynamicConfig',
    'integrations: [conditional && map()]',
    'integrations: [sitemap()]',
    'integrations: [map()], ...{ integrations: [] }',
    'other: { integrations: [map()] }'
  ])('skips valid, unused or dynamic sitemap settings such as %s', async options => {
    write(CONFIG_FILE, `${SITEMAP_IMPORT}\nexport default { ${options} }`)

    expect((await scan({ directory })).diagnostics).toEqual([])
  })

  test('respects file selection and off overrides for both checks', async () => {
    write(CONFIG_FILE, `${SITEMAP_IMPORT}\nexport default { integrations: [map()], output: "server" }`)

    expect((await scan({ directory, rules: STRICT_RULES, files: ['package.json'] })).diagnostics).toEqual([])
    expect(
      (await scan({ directory, rules: { ...STRICT_RULES, [ADAPTER_RULE]: 'off', [SITEMAP_RULE]: 'off' } })).diagnostics
    ).toEqual([])
    const all = await scan({ directory, rules: getPresetRules('all') })

    expect(all.diagnostics.map(diagnostic => diagnostic.ruleId).sort()).toEqual([ADAPTER_RULE, SITEMAP_RULE])
    expect(all.errorCount).toBe(2)
  })

  test('reports missing adapter once on output server only when enabled', async () => {
    const filePath = write(
      CONFIG_FILE,
      ["const output = 'server' as const", 'export default defineConfig({', '  output', '})'].join('\n')
    )

    write(
      'src/pages/index.astro',
      '---\nexport const prerender = false\n---\n<Page server:defer><p slot="fallback" /></Page>'
    )

    expect((await scan({ directory })).diagnostics).toEqual([])
    const strict = await scan({ directory, rules: STRICT_RULES })

    expect(strict.diagnostics).toMatchObject([
      { filePath, ruleId: ADAPTER_RULE, line: 3, column: 3, severity: 'error' }
    ])
    expect(strict.diagnostics[0]?.message).toContain('adapter')
  })

  test.each([
    "export default { output: 'server', adapter: node() }",
    "export default { output: 'server', adapter: getAdapter() }",
    "export default { ...dynamicConfig, output: 'server' }",
    "export default { output: 'server', integrations: [host()] }",
    "export default { output: 'server', integrations: resolveIntegrations() }",
    "export default { output: 'server', integrations: [...extra] }",
    'export default buildConfig()'
  ])('skips configured or potentially injected adapters in %s', async config => {
    write(CONFIG_FILE, config)
    write('src/pages/data.ts', 'export const prerender = false')

    expect((await scan({ directory, rules: STRICT_RULES })).diagnostics).toEqual([])
  })

  test('reports a real server island directive when the config uses a static source directory', async () => {
    write(CONFIG_FILE, 'export default { srcDir: "./app" }')
    const filePath = write(
      'app/components/Nav.astro',
      ['<!-- <Avatar server:defer /> -->', '{show && <Avatar server:defer><p slot="fallback" /></Avatar>}'].join('\n')
    )
    const result = await scan({ directory, rules: { [ADAPTER_RULE]: 'warn' }, files: [filePath] })

    expect(result.diagnostics).toMatchObject([
      { filePath, ruleId: ADAPTER_RULE, line: 2, column: 18, severity: 'warning' }
    ])
    expect(result.diagnostics[0]?.message).toContain('server:defer')
  })

  test('uses the actual prerender export in Astro page frontmatter, including config-only scans', async () => {
    write(CONFIG_FILE, 'export default { output: "static" }')
    const filePath = write(
      'src/pages/index.astro',
      ['---', '// export const prerender = false', 'export const prerender = false', '---', '<p>Personalized</p>'].join(
        '\n'
      )
    )
    const result = await scan({ directory, files: [CONFIG_FILE], rules: STRICT_RULES })

    expect(result.diagnostics).toMatchObject([{ filePath, ruleId: ADAPTER_RULE, line: 3, column: 1 }])
    expect(result.diagnostics[0]?.message).toContain('prerender')
  })

  test.each(['js', 'ts'])(
    'checks %s endpoints without an Astro config, respecting selected and ignored files',
    async extension => {
      const filePath = write(
        `src/pages/data.${extension}`,
        'export const prerender = false\nexport const GET = () => new Response("ok")'
      )
      const result = await scan({ directory, rules: STRICT_RULES, files: [filePath] })

      expect(isProjectAuditDiscoveryPath(directory, filePath)).toBe(true)
      expect(isProjectAuditDiscoveryPath(directory, filePath, ['src/pages/**'])).toBe(false)
      expect(result.diagnostics).toMatchObject([{ filePath, ruleId: ADAPTER_RULE, line: 1, column: 1 }])
      expect((await scan({ directory, rules: STRICT_RULES, files: ['src/lib/utils.ts'] })).diagnostics).toEqual([])
      expect((await scan({ directory, rules: STRICT_RULES, ignore: ['src/pages/**'] })).diagnostics).toEqual([])
      const ignored = await scan({ directory, rules: STRICT_RULES, ignore: ['src/pages/**'], files: [filePath] })
      expect(ignored.diagnostics).toEqual([])
    }
  )

  test('ignores private routes, unrelated code, strings, comments and dynamic prerender values', async () => {
    write('src/pages/_private.ts', 'export const prerender = false')
    write('src/pages/_private/data.js', 'export const prerender = false')
    write('src/pages/prerender.ts', 'export const prerender = false || isStatic')
    write('src/components/Card.astro', '---\nexport const prerender = false\n---\n<p>Card</p>')
    write(
      'src/pages/index.astro',
      [
        '---',
        'const example = "<Avatar server:defer />"',
        '---',
        '<!-- <Avatar server:defer /> -->',
        '<script>const example = "export const prerender = false"</script>',
        '<p>server:defer</p>'
      ].join('\n')
    )

    const result = await scan({ directory, rules: STRICT_RULES })

    expect(result.diagnostics.some(diagnostic => diagnostic.ruleId === ADAPTER_RULE)).toBe(false)
  })
})
