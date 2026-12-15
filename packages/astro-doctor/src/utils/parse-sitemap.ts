import { SaxesParser } from 'saxes'

interface SitemapEntry {
  readonly line: number
  readonly value: string
}

interface Sitemap {
  readonly index: boolean
  readonly entries: SitemapEntry[]
}

export const parseSitemap = (xml: string): Sitemap | undefined => {
  const parser = new SaxesParser({ xmlns: true })
  const entries: SitemapEntry[] = []
  const path: string[] = []
  let root = ''
  let entry = ''
  let location = ''
  let line = 0
  let collecting = false

  parser.on('opentag', tag => {
    if (!path.length) {
      root = tag.local
      entry = root === 'sitemapindex' ? 'sitemap' : 'url'
    } else if (path.length === 1 && tag.local === entry) {
      location = ''
      line = parser.line
    }
    collecting = path.at(-1) === entry && path.at(-2) === root && tag.local === 'loc'
    path.push(tag.local)
  })
  const append = (text: string) => {
    if (collecting) location += text
  }
  parser.on('text', append)
  parser.on('cdata', append)
  parser.on('closetag', tag => {
    collecting = false
    path.pop()
    if (path.length === 1 && tag.local === entry) {
      entries.push({ value: location.trim(), line })
    }
  })
  try {
    parser.write(xml).close()
  } catch {
    return undefined
  }
  return ['sitemapindex', 'urlset'].includes(root) && entries.length
    ? { index: root === 'sitemapindex', entries }
    : undefined
}
