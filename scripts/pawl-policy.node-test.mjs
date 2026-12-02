import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadProject } from '@santi020k/pawl'

import { ESLint } from 'eslint'

const root = new URL('../', import.meta.url).pathname
const eslint = new ESLint({ cwd: root })
const { policy } = await loadProject(root)
const severity = rule => (Array.isArray(rule) ? rule[0] : rule)

for (const file of [
  'packages/astro-doctor/src/cli.ts',
  'packages/vscode-astro-doctor/src/extension.ts',
  'scripts/ci-affected.mjs',
  'eslint.config.js',
  'apps/docs/src/components/Nav.astro',
]) {
  test(`shared policy stays locked in resolved ${file}`, async () => {
    const config = await eslint.calculateConfigForFile(file)
    assert.ok(config)
    assert.equal(config.rules['simple-import-sort/imports'], undefined)
    for (const name of policy.locked) {
      if (name.startsWith('@typescript-eslint/') && /\.(?:mjs|js)$/.test(file)) continue
      assert.equal(severity(config.rules[name]), 2, `${file}: ${name}`)
    }
    for (const name of [
      'no-extraneous-dependencies',
      'no-unresolved',
      'no-cycle',
      'first',
      'no-self-import',
      'no-duplicates',
      'export',
    ]) {
      assert.ok(severity(config.rules[`import/${name}`]) > 0, `${file}: import/${name}`)
    }
  })
}

test('typed CLI retains floating promise checks and intentional console support', async () => {
  const config = await eslint.calculateConfigForFile('packages/astro-doctor/src/cli.ts')
  assert.equal(severity(config.rules['@typescript-eslint/no-floating-promises']), 2)
  assert.equal(severity(config.rules['no-console']), 0)
  const results = await eslint.lintText('Promise.resolve(1)\n', { filePath: 'packages/astro-doctor/src/cli.ts' })
  assert.ok(
    results
      .flatMap(result => result.messages)
      .some(message => message.ruleId === '@typescript-eslint/no-floating-promises'),
  )
})

test('Astro frontmatter still rejects debugger and uses its original parser', async () => {
  const config = await eslint.calculateConfigForFile('apps/docs/src/components/Nav.astro')
  assert.equal(config.languageOptions.parser.meta.name, 'astro-eslint-parser')
  const results = await eslint.lintText('---\ndebugger\n---\n<div />\n', {
    filePath: 'apps/docs/src/components/Nav.astro',
  })
  assert.ok(
    results
      .flatMap(result => result.messages)
      .some(message => message.ruleId === 'no-debugger' && message.severity === 2),
  )
})

test('runtime virtual modules are scoped to their host', async () => {
  const cli = await eslint.calculateConfigForFile('packages/astro-doctor/src/cli.ts')
  const extension = await eslint.calculateConfigForFile('packages/vscode-astro-doctor/src/extension.ts')
  const astro = await eslint.calculateConfigForFile('apps/docs/src/components/Nav.astro')
  assert.equal(cli.settings?.['import-x/core-modules'], undefined)
  assert.deepEqual(extension.settings['import-x/core-modules'], ['vscode'])
  assert.deepEqual(astro.settings['import-x/core-modules'], ['astro:components', 'astro:transitions'])
})
