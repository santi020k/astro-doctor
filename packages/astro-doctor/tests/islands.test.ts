import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { analyzeIslands, formatIslands } from '../src/analysis/islands.js'

describe('built page analysis', () => {
  let directory: string
  const write = (name: string, content: string) => {
    writeFileSync(join(directory, 'dist', name), content)
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'astro-doctor-islands-'))
    mkdirSync(join(directory, 'dist', '_astro'), { recursive: true })
  })
  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  test('finds hydrated components, inline scripts and static module graphs once per page', async () => {
    const counter = 'import "./shared.js"; import("./lazy.js")'
    const renderer = 'export * from "./shared.js"'
    const shared = 'import "./counter.js"'
    const inline = 'import "/_astro/shared.js"; console.log("é")'

    write('_astro/counter.js', counter)
    write('_astro/renderer.js', renderer)
    write('_astro/shared.js', shared)
    write('_astro/lazy.js', 'unused')
    write(
      'index.html',
      `
      <script type="application/ld+json">{"json":true}</script>
      <script type="module">${inline}</script>
      <link rel="modulepreload" href="/_astro/shared.js">
      <astro-island client="load" component-url="/_astro/counter.js?v=private" renderer-url="/_astro/renderer.js" props="private"></astro-island>
      <astro-island client='only' component-url='./_astro/counter.js'></astro-island>
      <astro-island client="visible" component-url="/_astro/counter.js"></astro-island>
      <template><astro-island client="load" component-url="/skip.js"></astro-island></template>
      <!-- <script src="skip.js"></script> -->`
    )
    write('404.html', 'No scripts')

    const report = await analyzeIslands(directory, { maxEager: 1 })
    const [page, empty] = report.pages

    expect(report.pages).toHaveLength(2)
    expect(page).toMatchObject({
      filePath: 'index.html',
      islandCount: 3,
      eagerCount: 2,
      jsBytes: Buffer.byteLength(counter + renderer + shared + inline),
      inlineJsBytes: Buffer.byteLength(inline),
      unresolvedScripts: [],
      directives: { load: 1, only: 1, visible: 1 }
    })
    expect(page?.scripts).toHaveLength(3)
    expect(page?.violations).toHaveLength(1)
    expect(empty).toMatchObject({ filePath: '404.html', islandCount: 0, jsBytes: 0 })
    expect(JSON.stringify(report)).not.toContain('private')
    expect(formatIslands(report)).toContain('client:visible')
    expect(formatIslands(report)).toContain('counter.js')
  })

  test('resolves deployed base paths, relative URLs, and shared scripts per page', async () => {
    mkdirSync(join(directory, 'dist', 'about'))
    write('about/index.html', '<script type=module src="../_astro/app.js"></script>')
    write('index.html', '<script src="/blog/_astro/app.js"></script><script src="/blog/_astro/app.js#top"></script>')
    write('_astro/app.js', 'a'.repeat(1000))

    const report = await analyzeIslands(directory, { base: '/blog', maxJsKb: 1 })

    expect(report.pages.map(page => page.jsBytes)).toEqual([1000, 1000])
    expect(report.pages.every(page => page.violations.length === 0)).toBe(true)
  })

  test('never reads escaped URLs or linked files outside the build, or includes external query data', async () => {
    writeFileSync(join(directory, 'outside.js'), 'private')
    symlinkSync(join(directory, 'outside.js'), join(directory, 'dist', 'link.js'))
    write(
      'index.html',
      `<script src="link.js"></script><script src="missing.js"></script>
      <script src="/${encodeURIComponent('../outside.js')}"></script><script src="https://cdn.example/app.js?token=private"></script>`
    )
    const report = await analyzeIslands(directory, { maxJsKb: 10 })

    expect(report.pages[0]).toMatchObject({ jsBytes: 0, externalScriptCount: 1 })
    expect(report.pages[0]?.unresolvedScripts.length).toBeGreaterThan(1)
    expect(report.pages[0]?.violations).toHaveLength(1)
    expect(JSON.stringify(report)).not.toContain('private')
  })

  test('keeps inline component URLs out of the output and tracks them as external', async () => {
    write('index.html', '<astro-island component-url="data:text/javascript,private" client="load"></astro-island>')

    const report = await analyzeIslands(directory)

    expect(report.pages[0]?.externalScriptCount).toBe(1)
    expect(JSON.stringify(report)).not.toContain('private')
  })

  test('reports an over-budget inline script in a custom output directory', async () => {
    write('index.html', '<script>example()</script>')

    const report = await analyzeIslands(directory, { outDir: 'dist', maxJsKb: 0 })

    expect(report.pages[0]?.violations).toHaveLength(1)
    expect(formatIslands(report)).toContain('0 kB')
  })

  test('distinguishes an empty build from a clean page', async () => {
    await expect(analyzeIslands(directory)).rejects.toThrow('No HTML')
    await expect(analyzeIslands(directory, { outDir: 'missing' })).rejects.toThrow('build')
  })
})
