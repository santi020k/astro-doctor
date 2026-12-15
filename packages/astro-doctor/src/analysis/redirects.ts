import { MAX_REDIRECT_HOPS, REDIRECT_STATUSES, REWRITE_STATUS } from '../constants.js'

interface RedirectRule {
  readonly source: string
  readonly destination: string
  readonly rewrite: boolean
  readonly line: number
}

const matchPath = (pattern: string, path: string): Map<string, string> | undefined => {
  const parts = path.split('/')
  const tokens = pattern.split('/')
  const parameters = new Map<string, string>()

  for (const [index, token] of tokens.entries()) {
    const part = parts[index]
    if (part === undefined) return undefined
    if (token.includes('*')) {
      const rest = parts.slice(index).join('/')
      const [prefix = '', suffix = ''] = tokens.slice(index).join('/').split('*')
      if (rest.length < prefix.length + suffix.length || !rest.startsWith(prefix) || !rest.endsWith(suffix))
        return undefined
      parameters.set('splat', rest.slice(prefix.length, rest.length - suffix.length))
      return parameters
    }
    if (token.startsWith(':') && part) parameters.set(token.slice(1), part)
    else if (part !== token) return undefined
  }
  return tokens.length === parts.length ? parameters : undefined
}

export const readRedirects = (source: string, origin: string) => {
  const rules: RedirectRule[] = []
  const staticRoutes = new Map<string, number>()
  for (const [index, line] of source.split(/\r?\n/u).entries()) {
    const [from, destination, status] = line.trim().split(/\s+/u)
    if (!from || from.startsWith('#') || !destination || (status && !REDIRECT_STATUSES.has(status))) continue
    const path = from.startsWith(`${origin}/`) ? from.slice(origin.length) : from
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('?') || path.includes('#')) continue
    const rewrite = status === REWRITE_STATUS
    if (rewrite && (!destination.startsWith('/') || destination.startsWith('//'))) continue
    const rule = { source: path, destination, rewrite, line: index + 1 }
    if (!path.includes('*') && !path.includes('/:') && !staticRoutes.has(path)) staticRoutes.set(path, rule.line)
    rules.push(rule)
  }

  const matchPathRule = (path: string): RedirectRule | undefined => {
    for (const rule of rules) {
      if (path === rule.source) return rule
      if (!rule.source.includes('*') && !rule.source.includes('/:')) continue
      const parameters = matchPath(rule.source, path)
      if (!parameters) continue
      const destination = rule.destination.replaceAll(
        /:([\w-]+)/gu,
        (token: string, name: string) => parameters.get(name) ?? token
      )
      return { ...rule, destination }
    }
    return undefined
  }

  const matches = new Map<string, RedirectRule | undefined>()
  const match = (url: URL): RedirectRule | undefined => {
    if (!rules.length || url.origin !== origin) return undefined
    if (!matches.has(url.pathname)) matches.set(url.pathname, matchPathRule(url.pathname))
    return matches.get(url.pathname)
  }
  const resolveRedirect = (input: URL): URL | null => {
    let url = input
    const visited = new Set<string>()
    for (;;) {
      const rule = match(url)
      if (!rule) return url
      if (visited.has(url.pathname) || visited.size >= MAX_REDIRECT_HOPS) return null
      visited.add(url.pathname)
      const next = URL.parse(rule.destination, url)
      if (!next) return null
      if (!rule.destination.includes('#')) next.hash = url.hash
      if (rule.rewrite) return next
      url = next
    }
  }

  return { resolveRedirect, staticRoutes, isRewrite: (url: URL) => Boolean(match(url)?.rewrite) }
}
