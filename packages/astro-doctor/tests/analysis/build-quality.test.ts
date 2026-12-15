import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { formatSiteReport } from '../../src/analysis/built-site.js'
import { analyzeIslands } from '../../src/analysis/islands.js'
import { analyzeLinks } from '../../src/analysis/links.js'

describe('deployment-aware checks', () => {
  let directory: string
  const write = (file: string, content: string) => {
    const path = join(directory, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'astro-doctor-build-'))
  })
  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  test('shares static config and split output discovery, with explicit overrides', async () => {
    write(
      'astro.config.mjs',
      "throw Error('never execute'); export default { outDir: './.astro-dist', site: 'https://example.org', base: '/docs' }"
    )
    write('.astro-dist/client/index.html', '<script src="https://example.org/docs/app.js"></script>')
    write('.astro-dist/client/app.js', 'run()')
    write('.astro-dist/server/entry.mjs', '')
    write('other/index.html', '<script src="/alt/app.js"></script>')
    write('other/app.js', 'test()')
    expect((await analyzeIslands(directory)).pages).toMatchObject([{ jsBytes: 5, unresolvedScripts: [] }])
    expect((await analyzeIslands(directory, { outDir: 'other', base: '/alt/' })).pages).toMatchObject([{ jsBytes: 6 }])
  })

  test('resolves static redirects, rewrites, splats, parameters and fragments in order', async () => {
    write(
      'dist/_redirects',
      [
        '# routes',
        '/old /step 302',
        '/step /docs/#intro 301',
        '/archive/* /docs/:splat 308',
        '/go/:slug /docs/:slug/ 307',
        '/alias /docs/ 200',
        '/away https://example.org/ 301',
        '/archive/* /wrong',
        '/another /docs/'
      ].join('\n')
    )
    write(
      'dist/index.html',
      '<a href="/old"></a><a href="/archive/a#ok"></a><a href="/go/a"></a><a href="/away"></a><a href="/alias#intro"></a><a href="/another#bad"></a>'
    )
    write('dist/docs/index.html', '<div id="intro"></div>')
    write('dist/docs/a/index.html', '<div id="ok"></div>')
    expect((await analyzeLinks(directory)).issues).toMatchObject([{ code: 'missing-fragment' }])
  })

  test('checks fragments at the final page of mixed deployment and HTML redirects', async () => {
    write('dist/index.html', '<a href="/start#ok"></a>\n<a href="/start#missing"></a>')
    write('dist/_redirects', '/start /old 301\n/intermediate /new/ 302')
    write('dist/old.html', '<meta http-equiv="refresh" content="0;url=/intermediate">')
    write('dist/new/index.html', '<p id="ok">Content</p>')
    expect((await analyzeLinks(directory)).issues).toMatchObject([
      { code: 'missing-fragment', filePath: 'index.html', line: 2 }
    ])
  })

  test('detects redirect loops, invalid destinations and duplicate IDs', async () => {
    write('dist/_redirects', '/first /second\n/second /first\n/bad /missing\n/infinite/* /infinite/x/:splat')
    write(
      'dist/index.html',
      '<h1 id="top"></h1>\n<p id="top"></p><a href="/first"></a><a href="/bad"></a><a href="/infinite/test"></a>'
    )
    const report = await analyzeLinks(directory)
    expect(report.issues).toContainEqual(expect.objectContaining({ code: 'duplicate-id', line: 2 }))
    expect(report.issues.map(issue => issue.code)).toContain('broken-redirect')
    expect(report.issues.filter(issue => issue.code === 'redirect-loop').length).toBeGreaterThanOrEqual(2)
  })

  test('excludes intentional routes without hiding unrelated broken links', async () => {
    write('dist/index.html', '<a href="/versions/v1/"></a><a href="/draft"></a><a href="/unknown"></a>')
    write('dist/draft/index.html', '<a href="/missing"></a>')
    expect(await analyzeLinks(directory, { exclude: ['/versions/**', 'draft/**'] })).toMatchObject({
      pageCount: 1,
      issues: [{ target: '/unknown' }]
    })
  })

  test('suggests a verified base, retains every issue and groups repeated targets in text', async () => {
    write('dist/index.html', '<a href="/v5/a/"></a><a href="/v5/"></a><img src="/v5/logo.png">'.repeat(20))
    write('dist/a/index.html', '')
    write('dist/logo.png', '')
    const report = await analyzeLinks(directory)
    expect(report.issues).toHaveLength(60)
    expect(report).toMatchObject({ suggestedBase: '/v5/' })
    expect(formatSiteReport(report)).toContain('--base /v5/')
    expect(formatSiteReport(report).split('\n').length).toBeLessThan(10)
    expect((await analyzeLinks(directory, { base: '/v5/' })).issues).toEqual([])
  })
})
