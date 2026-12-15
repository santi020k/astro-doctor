import { isPlainObject } from './is-plain-object.js'
import { parseWebUrl } from './parse-web-url.js'

export const parseJsonLd = (source: string): ReadonlySet<string> | undefined => {
  const pending: unknown[] = []
  try {
    pending.push(JSON.parse(source))
  } catch {
    return undefined
  }

  const urls = new Set<string>()
  for (const node of pending) {
    if (Array.isArray(node)) {
      if (!node.length) return undefined
      for (const child of node) pending.push(child)
      continue
    }
    if (!isPlainObject(node) || !Object.keys(node).length) return undefined
    if ('@graph' in node) pending.push(node['@graph'])
    for (const field of [node.url, node['@id'], node.mainEntityOfPage]) {
      const value = isPlainObject(field) ? field['@id'] : field
      if (typeof value !== 'string') continue
      const url = parseWebUrl(value)
      if (url) {
        url.hash = ''
        urls.add(url.href)
      }
    }
  }
  return urls
}
