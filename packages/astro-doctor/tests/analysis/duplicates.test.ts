import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { analyzeDuplicates, formatDuplicates } from '../../src/analysis/duplicates.js'

const card = '<article class="card"><h2>{title}</h2><p>Private text</p><a href={url}>Open</a></article>'

describe('duplicate Astro templates', () => {
  let directory: string

  const writeTemplate = (filePath: string, markup: string): void => {
    const absolutePath = join(directory, filePath)

    mkdirSync(dirname(absolutePath), { recursive: true })
    writeFileSync(absolutePath, markup)
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'astro-doctor-duplicates-'))
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  test('groups equivalent markup across files and in the same file with relative locations', async () => {
    writeTemplate('src/two.astro', `---\nconst title = 'Example'\n---\n  ${card}\n${card}`)
    writeTemplate(
      'src/one.astro',
      `<article class='card'>
        <h2>{ title }</h2>
        <!-- editorial note -->
        <p>Private text</p>
        <a href={url}>Open</a>
      </article>`
    )

    const report = await analyzeDuplicates(directory)

    expect(report).toEqual({
      fileCount: 2,
      skippedFiles: [],
      groups: [
        {
          elementCount: 4,
          occurrences: [
            { filePath: 'src/one.astro', line: 1, column: 1 },
            { filePath: 'src/two.astro', line: 4, column: 3 },
            { filePath: 'src/two.astro', line: 5, column: 1 }
          ]
        }
      ]
    })
    const summary = formatDuplicates(report)

    expect(summary).toContain('src/two.astro:4:3')
    expect(summary).toContain('3 occurrences')
    expect(summary).not.toContain('Private text')
    expect(JSON.stringify(report)).not.toContain('Private text')
  })

  test('reports only the largest repeated parent when all copies of a child are contained', async () => {
    const section = `<section><div>${card}</div></section>`

    writeTemplate('index.astro', `${section}\n${section}`)

    expect((await analyzeDuplicates(directory)).groups).toEqual([
      {
        elementCount: 6,
        occurrences: [
          { filePath: 'index.astro', line: 1, column: 1 },
          { filePath: 'index.astro', line: 2, column: 1 }
        ]
      }
    ])
  })

  test('keeps independently repeated subtrees and finds candidates inside expressions', async () => {
    writeTemplate('index.astro', `<div>${card}</div>\n<div>${card}</div>\n{show && ${card}}`)

    const { groups } = await analyzeDuplicates(directory)

    expect(groups.map(group => [group.elementCount, group.occurrences.length])).toEqual([
      [5, 2],
      [4, 3]
    ])
    expect(groups[1]?.occurrences.at(-1)).toEqual({ filePath: 'index.astro', line: 3, column: 10 })
  })

  test('distinguishes directives, slots, text, attributes and JavaScript expressions', async () => {
    const panel = '<Panel client:load><h2 slot="title">{title}</h2><p>Text</p><a href={url}>Open</a></Panel>'

    writeTemplate(
      'index.astro',
      [
        panel,
        panel.replace('client:load', 'client:idle'),
        panel.replace('slot="title"', 'slot="status"'),
        panel.replace('Text', 'Other'),
        panel.replace('{url}', '{target}'),
        panel.replace('{title}', '{description}'),
        panel.replace('<a ', '<a class="link" ')
      ].join('\n')
    )

    expect((await analyzeDuplicates(directory)).groups).toEqual([])
  })

  test('excludes tiny fragments, document boilerplate, scripts and raw examples', async () => {
    const page = `---
      const sample = '${card}'
    ---
    <html>
      <head><title>Page</title><link rel="icon" href="/icon.png" /><meta charset="UTF-8" /></head>
      <body>
        <div><span>Hi</span><span>Bye</span></div>
        <div><div><div><div></div></div></div></div>
        <pre is:raw>${card}</pre>
        <script>const example = '${card}'</script>
      </body>
    </html>`

    writeTemplate('index.astro', page)
    writeTemplate('home.astro', page)

    expect((await analyzeDuplicates(directory)).groups).toEqual([])
  })

  test('respects generated directories and explicit ignores', async () => {
    for (const folder of ['src', 'node_modules', 'dist', '.astro', 'coverage', 'vendor']) {
      writeTemplate(`${folder}/card.astro`, card)
    }

    expect(await analyzeDuplicates(directory, ['vendor/**'])).toEqual({ fileCount: 1, skippedFiles: [], groups: [] })
  })

  test('avoids counting linked files as additional source copies', async () => {
    writeTemplate('card.astro', card)
    symlinkSync(join(directory, 'card.astro'), join(directory, 'linked.astro'))

    const report = await analyzeDuplicates(directory)

    expect(report.groups).toEqual([])
    expect(report.skippedFiles).toEqual(['linked.astro'])
  })

  test('reports parse failures by relative path and still checks the rest', async () => {
    writeTemplate('broken.astro', '<div x={>private-value</div>')
    writeTemplate('valid.astro', `${card}\n${card}`)

    const report = await analyzeDuplicates(directory)

    expect(report.fileCount).toBe(2)
    expect(report.skippedFiles).toEqual(['broken.astro'])
    expect(report.groups).toHaveLength(1)
    expect(formatDuplicates(report)).toContain('broken.astro')
    expect(formatDuplicates(report)).not.toContain('private-value')
  })

  test('describes an empty scan', async () => {
    const report = await analyzeDuplicates(directory)

    expect(report).toEqual({ fileCount: 0, skippedFiles: [], groups: [] })
    expect(formatDuplicates(report)).toContain('0 files')
  })
})
