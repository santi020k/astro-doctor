import { parseWebUrl } from './parse-web-url.js'

export const getSitemapOrigins = (values: readonly string[] = []): ReadonlySet<string> => {
  const origins = new Set<string>()
  for (const value of values) {
    const url = parseWebUrl(value)
    if (!url || !/^https?:\/\/[^/?#\\\s]+\/?$/iu.test(value)) {
      throw new Error('Use an HTTP or HTTPS origin such as https://docs.example.org with --sitemap-origin.')
    }
    origins.add(url.origin)
  }
  return origins
}
