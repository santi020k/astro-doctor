import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test, vi } from 'vitest'

import { PROJECT_AUDITS, RULES } from '../../../apps/docs/src/data/rules.js'
import { runCli } from '../src/cli.js'
import { getRuleCatalog } from '../src/rule-catalog.js'
import { scan } from '../src/scanner/index.js'

describe('documentation', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('documents the same scan flags as --help in the CLI options table', async () => {
    const output = vi.spyOn(console, 'log').mockImplementation(vi.fn())
    await runCli(['--help'])
    const help = String(output.mock.calls[0]?.[0])
    const options = help.slice(help.indexOf('Scan options:'), help.indexOf('Install options:'))
    const flags = [...options.matchAll(/^[ \t]+(?:-\w, )?(--[a-z-]+)/gmu)].map(match => match[1])
    const reference = readFileSync(new URL('../../../apps/docs/src/pages/docs/cli.astro', import.meta.url), 'utf8')
    const table = /<Table aria-label="CLI options"[^>]*>([\s\S]*?)<\/Table>/u.exec(reference)?.[1] ?? ''
    const documented = [...table.matchAll(/<td><code>(?:-\w, )?(--[a-z-]+)/gu)].map(match => match[1])

    expect(flags).toContain('--help')
    expect(documented.sort()).toEqual(flags.sort())
  })

  test('lists the template rules and project audits with their default category and severity', () => {
    const catalog = getRuleCatalog('recommended')
    const templates = catalog.filter(rule => rule.source === 'template' || rule.source === 'both')
    const audits = catalog.filter(rule => rule.source === 'project' || rule.source === 'both')
    expect(RULES.map(rule => rule.id).sort()).toEqual(templates.map(rule => rule.ruleId))
    expect(PROJECT_AUDITS.map(rule => rule.id).sort()).toEqual(audits.map(rule => rule.ruleId))
    for (const rule of [...RULES, ...PROJECT_AUDITS]) {
      const severity = 'preset' in rule && rule.preset !== 'recommended' ? 'off' : rule.severity
      expect(catalog).toContainEqual(expect.objectContaining({ ruleId: rule.id, category: rule.category, severity }))
    }
  })

  test('each template rule flags its bad example and accepts the corrected example', async ({ onTestFinished }) => {
    const directory = mkdtempSync(join(tmpdir(), 'astro-doctor-examples-'))
    onTestFinished(() => {
      rmSync(directory, { recursive: true, force: true })
    })
    const examples = RULES.flatMap(rule =>
      ['bad', 'good'].map(variant => ({
        ruleId: rule.id,
        filePath: join(directory, `${rule.slug}-${variant}.astro`),
        code: variant === 'bad' ? rule.bad.code : rule.good.code,
        shouldReport: variant === 'bad'
      }))
    )
    for (const example of examples) writeFileSync(example.filePath, example.code)
    const { diagnostics } = await scan({ directory, templateOnly: true })
    const mismatches = examples.filter(example => {
      const reported = diagnostics.some(item => item.filePath === example.filePath && item.ruleId === example.ruleId)
      return reported !== example.shouldReport
    })
    expect(mismatches).toEqual([])
  })
})
