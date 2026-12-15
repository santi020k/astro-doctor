import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { DEFAULT_CACHE_DIRECTORY_NAME } from '../../src/constants.js'
import { getNestedProjectPatterns } from '../../src/utils/get-nested-project-patterns.js'
import { scanRepositoryApp } from '../../src/utils/scan-repository-app.js'

describe('scanRepositoryApp', () => {
  let directory: string

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'astro-doctor-app-'))
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  test('uses the recommended preset without executing app config or touching existing caches', async () => {
    const page = join(directory, 'index.astro')
    const source = '<img src="/hero.png" />'
    const cache = join(directory, DEFAULT_CACHE_DIRECTORY_NAME)

    mkdirSync(join(directory, '.astro-doctor'))
    writeFileSync(cache, 'project cache')
    writeFileSync(join(directory, 'astro.config.mjs'), 'throw new Error("Astro config executed")')
    writeFileSync(join(directory, 'doctor.config.mjs'), 'throw new Error("Doctor config executed")')
    writeFileSync(join(directory, 'eslint.config.mjs'), 'throw new Error("ESLint config executed")')
    writeFileSync(page, source)

    const result = await scanRepositoryApp(directory, [])

    expect(result.timings?.cacheEnabled).toBe(false)
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ ruleId: 'astro-doctor/use-astro-image' }))
    expect(readFileSync(page, 'utf8')).toBe(source)
    expect(readFileSync(cache, 'utf8')).toBe('project cache')
  })

  test('parses frontmatter with nested SVG templates before an object literal', async () => {
    writeFileSync(
      join(directory, 'index.astro'),
      [
        '---',
        'const drawing = `data:image/svg+xml,${encodeURIComponent(',
        '  `<svg></svg>`',
        ')}`',
        'const items = [{ id: "icon", drawing }]',
        '---',
        '<div>{items.length}</div>'
      ].join('\n')
    )
    const report = await scanRepositoryApp(directory, [])
    expect(report.diagnostics).toEqual([])
  })

  test('excludes nested app directories literally, without ignoring sibling folders', async () => {
    const nested = join(directory, '[site]')
    const sibling = join(directory, 's')

    mkdirSync(nested)
    mkdirSync(sibling)
    writeFileSync(join(nested, 'index.astro'), '<img src="/hero.png" />')
    writeFileSync(join(sibling, 'index.astro'), '<p>Clean</p>')

    const patterns = getNestedProjectPatterns(directory, [directory, nested, `${directory}-sibling`])
    const result = await scanRepositoryApp(directory, patterns)

    expect(patterns).toHaveLength(1)
    expect(result).toMatchObject({ astroFileCount: 1, diagnostics: [] })
  })
})
