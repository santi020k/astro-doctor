import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { checkExternalLinks } from '../../src/analysis/external-links.js'
import { analyzeLinks } from '../../src/analysis/links.js'
import { analyzeSeo } from '../../src/analysis/seo.js'

vi.mock('../../src/analysis/external-links.js', () => ({ checkExternalLinks: vi.fn() }))

const site = 'https://example.org'
const page = (name: string, path: string, extra = '') => `<!doctype html><html><head>
  <title>${name}</title><meta name="description" content="Read ${name}">
  <meta property="og:title" content="${name}"><meta property="og:type" content="website">
  <meta property="og:url" content="${site}${path}"><meta property="og:image" content="${site}/card.png">
  <link rel="canonical" href="${site}${path}">${extra}</head><body>Test</body></html>`

describe('built site audits', () => {
  let directory: string
  const write = (file: string, content: string) => {
    const path = join(directory, 'dist', file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  const writeSitemap = (...urls: string[]) => {
    write('card.png', '')
    write('robots.txt', `User-agent: *\nSitemap: ${site}/sitemap.xml`)
    write('sitemap.xml', `<urlset>${urls.map(url => `<url><loc>${url}</loc></url>`).join('\n')}</urlset>`)
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'astro-doctor-site-'))
  })
  afterEach(() => {
    vi.clearAllMocks()
    rmSync(directory, { recursive: true, force: true })
  })

  test('resolves base, directory and file routes, fragments, relative assets, and same-origin URLs', async () => {
    writeFileSync(join(directory, 'astro.config.ts'), `export default defineConfig({ base: '/docs', site: '${site}' })`)
    write(
      'index.html',
      `
      <a href="guide?color=blue#intro"></a><a href="/docs/guide/#caf%C3%A9"></a>
      <a href="${site}/docs/file"></a><a href="/docs"></a><a href="#top"></a>
      <a href="mailto:hi@example.org"></a><a href="tel:123"></a>
      <a href="https://another.example"></a><a href="#:~:text=more"></a>
      <img src="a%20b.png" srcset="data:image/png;base64,abc 1x, a%20b.png 2x">
      <template><a href="absent"></a></template><!-- <script src="fake.js"></script> -->`
    )
    write('a b.png', 'ok')
    write('guide/index.html', '<h1 id="café"></h1><a name="intro"></a><a href="../file.html"></a>')
    write('file.html', '<base href="/docs/guide/"><a href="#intro"></a>')

    expect(await analyzeLinks(directory)).toMatchObject({ pageCount: 3, issues: [], externalChecked: 0 })
    expect(checkExternalLinks).not.toHaveBeenCalled()
  })

  test('reports missing files and anchors at their source without leaking private query parameters', async () => {
    write(
      'index.html',
      `<a href="/posts#absent"></a>
      <a href="/missing?token=private"></a>
      <script src="/not-found.js"></script>
      <source srcset="missing.webp 1x, exists.webp 2x">
      <link href="/styles.css" rel="stylesheet">
      <a href="#not-here"></a>
      <img src="/${encodeURIComponent('../outside.png')}">
      <img src="/linked.png">
      <video poster="/poster.jpg"></video>`
    )
    write('posts/index.html', '<div id="exists"></div>')
    write('exists.webp', '')
    writeFileSync(join(directory, 'outside.png'), 'private')
    symlinkSync(join(directory, 'outside.png'), join(directory, 'dist/linked.png'))

    const report = await analyzeLinks(directory)
    expect(report.issues.map(issue => issue.code)).toEqual([
      'missing-fragment',
      'broken-link',
      'missing-asset',
      'missing-asset',
      'missing-asset',
      'missing-fragment',
      'missing-asset',
      'missing-asset',
      'missing-asset'
    ])
    expect(report.issues[1]).toMatchObject({ filePath: 'index.html', line: 2, target: '/missing', severity: 'error' })
    expect(JSON.stringify(report)).not.toContain('private')
  })

  test('detects broken redirects and cycles without treating a normal refresh as a redirect', async () => {
    write('index.html', '<meta http-equiv="refresh" content="20">')
    write('first.html', '<meta http-equiv="Refresh" content="0; url=/second">')
    write('second.html', '<meta http-equiv="refresh" content="0;URL=\'/first.html\'">')
    write('gone.html', '<meta http-equiv="refresh" content="2;url=/gone-forever">')
    write('old.html', '<meta http-equiv="refresh" content="0; url=/">')

    const report = await analyzeLinks(directory)
    expect(report.issues.map(issue => issue.code)).toEqual(['redirect-loop', 'broken-redirect'])
  })

  test('marks unresolved server routes as uncertain while enforcing asset checks', async () => {
    writeFileSync(join(directory, 'astro.config.mjs'), "export default {output: 'server', outDir: 'dist/client'}")
    write('client/index.html', '<a href="/dashboard"></a>\n<img src="/missing.png">')

    expect((await analyzeLinks(directory)).issues).toMatchObject([
      { code: 'unverified-route', severity: 'warning' },
      { code: 'missing-asset', severity: 'error' }
    ])
  })

  test('selects prerendered client output in a split build and lets explicit settings win', async () => {
    writeFileSync(join(directory, 'astro.config.mjs'), "export default {site: 'https://old.example', base: '/old/'}")
    write('server/entry.mjs', '')
    write('client/index.html', `<a href="${site}/app/profile"></a><img src="/app/logo.svg">`)
    write('client/logo.svg', '')

    const report = await analyzeLinks(directory, { site, base: '/app/' })
    expect(report.issues).toMatchObject([{ code: 'unverified-route', filePath: 'index.html' }])
  })

  test('preserves static pages called client and server in a regular build', async () => {
    write('index.html', '<a href="/client/">Client</a><a href="/server/">Server</a>')
    write('server/index.html', '<a href="/">Home</a>')
    write('client/index.html', '<a href="/">Home</a>')

    expect(await analyzeLinks(directory)).toMatchObject({ pageCount: 3, issues: [] })
  })

  test('checks distinct external URLs only when requested, without fragments or credentials in output', async () => {
    const url = 'https://other.example/page?q=private'
    write('index.html', `<a href="${url}#here"></a><a href="${url}#there"></a><a href="${site}/"></a>`)
    vi.mocked(checkExternalLinks).mockResolvedValue(new Map([[url, 'HTTP 404']]))
    const report = await analyzeLinks(directory, { site, external: true })
    expect(checkExternalLinks).toHaveBeenCalledWith([url])
    expect(report.externalChecked).toBe(1)
    expect(report.issues[0]?.code).toBe('external-link')
    expect(report.issues[0]?.message).toContain('404')
    expect(JSON.stringify(report)).not.toContain('private')
  })

  test('accepts a complete site with an Astro sitemap index and excludes noindex, error and redirect pages', async () => {
    write(
      'index.html',
      page('Home', '/', '<meta name="title" content="Home"><meta name="canonical" content="ignored">')
    )
    write('card.png', '')
    write('drafts/hidden.html', '<meta name="robots" content="nofollow, noindex">')
    write('404.html', 'No page')
    write('redirect.html', '<meta http-equiv="refresh" content="0;url=/">')
    write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site}/sitemap-index.xml`)
    write('sitemap-index.xml', `<sitemapindex><sitemap><loc>${site}/sitemap-0.xml</loc></sitemap></sitemapindex>`)
    write(
      'sitemap-0.xml',
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site}/</loc></url></urlset>`
    )

    expect(await analyzeSeo(directory, { site })).toMatchObject({ pageCount: 4, issues: [] })
  })

  test('flags missing, repeated and invalid metadata and indexable drafts', async () => {
    write('index.html', page('Home', '/'))
    write('drafts/test/index.html', page('Home', '/drafts/test/'))
    write('card.png', '')
    write('second.html', '<title>Page</title><title>Other</title><link rel="canonical" href="/relative">')
    write('third.html', '<meta name="draft" content="true"><meta property="og:image" content="relative.jpg">')
    write('fourth.html', page('Fourth', '/absent'))
    write('fifth.html', page('Fifth', '/fifth', '<meta name="description" content="Duplicate">'))

    const report = await analyzeSeo(directory, { site })
    expect(report.issues.map(issue => issue.code)).toEqual(
      expect.arrayContaining([
        'missing-title',
        'duplicate-title',
        'missing-description',
        'duplicate-description',
        'missing-canonical',
        'invalid-canonical',
        'broken-canonical',
        'missing-open-graph',
        'invalid-open-graph',
        'indexable-draft',
        'missing-robots',
        'missing-sitemap'
      ])
    )
    expect(report.issues).toContainEqual(
      expect.objectContaining({
        filePath: 'index.html',
        code: 'duplicate-title',
        message: 'This title also appears in drafts/test/index.html.'
      })
    )
    expect(report.issues.filter(issue => issue.code === 'indexable-draft')).toHaveLength(2)
  })

  test('checks robots rules, missing sitemap references, excluded pages, and malformed sitemap XML', async () => {
    write('index.html', page('Home', '/'))
    write('card.png', '')
    write('news/index.html', page('News', '/news/'))
    write('hidden.html', '<meta name="robots" content="none">')
    write('robots.txt', `User-agent: *\nDisallow: /news\nSitemap: ${site}/missing.xml\nSitemap: /invalid.xml`)
    write(
      'sitemap.xml',
      `<urlset>
      <url><loc>${site}/news/</loc></url><url><loc>${site}/hidden</loc></url>
      <url><loc>${site}/gone</loc></url><url><loc>relative</loc></url></urlset>`
    )
    write('sitemap-bad.xml', '<urlset><url></urlset>')

    expect((await analyzeSeo(directory, { site })).issues.map(issue => issue.code)).toEqual(
      expect.arrayContaining([
        'blocked-sitemap-page',
        'excluded-sitemap-page',
        'broken-sitemap-url',
        'invalid-sitemap-url',
        'invalid-sitemap',
        'broken-sitemap-reference',
        'invalid-sitemap-reference'
      ])
    )
  })

  test('checks custom XML files and respects the most specific robots directive for general crawlers', async () => {
    write('news/public/index.html', page('News', '/news/public/'))
    write('card.png', '')
    write(
      'robots.txt',
      `User-agent: other\nDisallow: /\nUser-agent: *\nDisallow: /news/\nAllow: /news/*lic/$\nSitemap: ${site}/custom.xml`
    )
    write(
      'custom.xml',
      `<urlset xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
      <url><loc><![CDATA[${site}/news/public/]]></loc>
      <image:image><image:loc>${site}/nested.jpg</image:loc></image:image></url></urlset>`
    )

    expect((await analyzeSeo(directory, { site })).issues).toEqual([])
  })

  test('distinguishes foreign sitemap origins from invalid URLs and skips only explicitly allowed origins', async () => {
    const remote = 'https://docs.example.org'
    write('index.html', page('Home', '/'))
    writeSitemap(`${site}/`, `${remote}/guide?token=private`, `${remote}/invalid#section`, `${remote}:8443/`)

    const report = await analyzeSeo(directory, { site })
    expect(report.issues).toMatchObject([
      { code: 'foreign-sitemap-origin', target: remote, line: 2, severity: 'error' },
      { code: 'invalid-sitemap-url', line: 3 },
      { code: 'foreign-sitemap-origin', target: `${remote}:8443` }
    ])
    expect(report.issues[0]?.message).toContain(`--sitemap-origin ${remote}`)
    expect(JSON.stringify(report)).not.toContain('private')

    const allowed = await analyzeSeo(directory, { site, sitemapOrigins: [`${remote}/`, `${remote}:8443`] })
    expect(allowed.externalSkipped).toBe(2)
    expect(allowed.issues).toMatchObject([{ code: 'invalid-sitemap-url' }])
    expect(checkExternalLinks).not.toHaveBeenCalled()
  })

  test('requires a bare HTTP or HTTPS origin and keeps matching local entries subject to checks', async () => {
    write('index.html', page('Home', '/'))
    writeSitemap(`${site}/gone`)
    const invalid = ['example.org', 'ftp://example.org', `${site}/guide`, `${site}?query`, `${site}#fragment`]
    await Promise.all(
      invalid.map(origin =>
        expect(analyzeSeo(directory, { site, sitemapOrigins: [origin] })).rejects.toThrow('--sitemap-origin')
      )
    )
    const report = await analyzeSeo(directory, { site, sitemapOrigins: [site] })
    expect(report.issues).toMatchObject([{ code: 'broken-sitemap-url' }])
  })

  test('compares local canonical URLs in both directions across sitemap indexes only on request', async () => {
    write('index.html', page('Home', '/'))
    write('guide/index.html', page('Guide', '/guide/'))
    write('blog/index.html', page('Blog', '/blog/'))
    write('card.png', '')
    write('robots.txt', `Sitemap: ${site}/sitemap-index.xml`)
    write(
      'sitemap-index.xml',
      `<sitemapindex>
      <sitemap><loc>${site}/articles.xml</loc></sitemap>
      <sitemap><loc>https://other.example.org/map.xml</loc></sitemap>
    </sitemapindex>`
    )
    write('articles.xml', `<urlset><url><loc>${site}/</loc></url><url><loc>${site}/guide</loc></url></urlset>`)
    const options = { site, sitemapOrigins: ['https://other.example.org'] }
    expect(await analyzeSeo(directory, options)).toMatchObject({ issues: [], externalSkipped: 1 })

    const report = await analyzeSeo(directory, { ...options, requireSitemapCoverage: true })
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'missing-sitemap-page', filePath: 'blog/index.html', target: '/blog/' }),
        expect.objectContaining({ code: 'missing-sitemap-page', filePath: 'guide/index.html', target: '/guide/' }),
        expect.objectContaining({ code: 'non-canonical-sitemap-url', filePath: 'articles.xml', target: '/guide' })
      ])
    )
    expect(report.issues).toHaveLength(3)
  })

  test('does not require exclusions, redirect, noindex or error pages in the sitemap or structured data', async () => {
    write('index.html', page('Home', '/', `<script type="application/ld+json">{"url":"${site}/"}</script>`))
    write('private/index.html', '<title>App</title>')
    write('hidden.html', '<meta name="robots" content="noindex">')
    write('moved.html', '<meta http-equiv="refresh" content="0;url=/">')
    write('404.html', 'Not found')
    writeSitemap(`${site}/`, `${site}/private/`)

    const report = await analyzeSeo(directory, {
      site,
      requireSitemapCoverage: true,
      requireJsonLd: true,
      exclude: ['private/**']
    })
    expect(report).toMatchObject({ pageCount: 4, issues: [] })
  })

  test('warns about canonical URLs shared by different indexable pages and preserves case in paths', async () => {
    write('index.html', page('Home', '/'))
    write('alias.html', page('Alias', '/'))
    write('hidden.html', page('Hidden', '/', '<meta name="robots" content="none">'))
    write('one.html', page('One', '/one'))
    write('One/index.html', page('Uppercase', '/One'))
    writeSitemap(`${site}/`, `${site}/one`, `${site}/One`)

    const report = await analyzeSeo(directory, { site })
    expect(report.issues).toMatchObject([{ code: 'duplicate-canonical', severity: 'warning', filePath: 'index.html' }])
    expect(report.issues[0]?.message).toContain('alias.html')
  })

  test('follows internal rewrites and rejects redirecting sitemap and canonical URLs', async () => {
    write('index.html', page('Home', '/guide/'))
    write('old/index.html', '<title>Obsolete page</title>')
    write('_redirects', '/guide/ /index.html 200\n/old/ /guide/ 301')
    writeSitemap(`${site}/guide/`, `${site}/old/`)

    const report = await analyzeSeo(directory, { site, requireSitemapCoverage: true })
    expect(report.issues).toMatchObject([{ code: 'excluded-sitemap-page', target: '/old/' }])
    write('index.html', page('Home', '/old/'))
    expect((await analyzeSeo(directory, { site })).issues).toMatchObject([
      { code: 'redirected-canonical', target: '/old/' },
      { code: 'excluded-sitemap-page', target: '/old/' }
    ])
  })

  test('accepts canonical JSON-LD nodes in arrays, graphs, and scripts outside the head', async () => {
    write(
      'index.html',
      page(
        'Home',
        '/',
        `<script type="application/ld+json">
      [{"@graph":[{"url":"${site}/other"},{"mainEntityOfPage":{"@id":"${site}/"}}]}]
    </script>`
      )
    )
    write(
      'guide/index.html',
      page('Guide', '/guide/').replace(
        'Test',
        `<script type="application/ld+json">
      {"url":"${site}/guide/"}
    </script>`
      )
    )
    writeSitemap(`${site}/`, `${site}/guide/`)
    expect((await analyzeSeo(directory, { site, requireJsonLd: true })).issues).toEqual([])
  })

  test('reports missing, malformed or conflicting JSON-LD only when requested and preserves line numbers', async () => {
    write('index.html', page('Home', '/', `\n<script type="application/ld+json">{invalid}</script>`))
    write('empty.html', page('Empty', '/empty', '<script type="application/ld+json">null</script>'))
    write(
      'guide/index.html',
      page('Guide', '/guide/', `<script type="application/ld+json">{"url":"${site}/"}</script>`)
    )
    write('missing.html', page('Missing', '/missing', '<script type="application/json">{}</script>'))
    writeSitemap(`${site}/`, `${site}/guide/`, `${site}/missing`, `${site}/empty`)
    expect((await analyzeSeo(directory, { site })).issues).toEqual([])
    expect((await analyzeSeo(directory, { site, requireJsonLd: true })).issues).toMatchObject([
      { code: 'invalid-json-ld', filePath: 'empty.html' },
      { code: 'conflicting-json-ld-url', filePath: 'guide/index.html' },
      { code: 'invalid-json-ld', filePath: 'index.html', line: 6 },
      { code: 'missing-json-ld', filePath: 'missing.html' }
    ])
  })

  test('rejects empty builds, invalid sites and linked pages outside the build', async () => {
    await expect(analyzeSeo(directory)).rejects.toThrow('No build')
    write('image.jpg', 'not HTML')
    await expect(analyzeLinks(directory)).rejects.toThrow('No HTML')
    write('index.html', 'ok')
    await expect(analyzeLinks(directory, { site: 'file:///tmp/' })).rejects.toThrow('site')
    await expect(analyzeSeo(directory, { base: '//host/' })).rejects.toThrow('base')
    writeFileSync(join(directory, 'outside.html'), 'private')
    symlinkSync(join(directory, 'outside.html'), join(directory, 'dist/link.html'))
    await expect(analyzeLinks(directory)).rejects.toThrow('Invalid HTML')
  })
})
