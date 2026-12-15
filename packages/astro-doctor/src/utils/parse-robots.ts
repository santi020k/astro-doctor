interface RobotRule {
  readonly pattern: string
  readonly allow: boolean
}

const matchesPath = (input: string, pattern: string) => {
  const exact = pattern.endsWith('$')
  const path = exact ? pattern.slice(0, -1) : pattern
  const [prefix = '', ...segments] = path.split('*')
  if (!input.startsWith(prefix)) return false
  if (!segments.length) return !exact || input === prefix

  let position = prefix.length
  const suffix = exact ? segments.pop() : undefined
  for (const segment of segments) {
    const index = input.indexOf(segment, position)
    if (index < 0) return false
    position = index + segment.length
  }

  return !suffix || input.slice(position).endsWith(suffix)
}

export const parseRobots = (text: string) => {
  const sitemaps: { line: number; value: string }[] = []
  const rules: RobotRule[] = []
  let wildcard = false
  let inRules = false

  for (const [index, rawLine] of text.split(/\r?\n/u).entries()) {
    const line = rawLine.split('#')[0]?.trim()
    if (!line) continue

    const delimiter = line.indexOf(':')
    if (delimiter < 0) continue
    const directive = line.slice(0, delimiter).trim().toLowerCase()
    const value = line.slice(delimiter + 1).trim()

    if (directive === 'sitemap') sitemaps.push({ line: index + 1, value })
    if (directive === 'user-agent') {
      wildcard = value === '*' || (wildcard && !inRules)
      inRules = false
    }
    if (directive === 'allow' || directive === 'disallow') {
      inRules = true
      if (wildcard && value) rules.push({ pattern: value, allow: directive === 'allow' })
    }
  }
  rules.sort(
    (first, second) => second.pattern.length - first.pattern.length || Number(second.allow) - Number(first.allow)
  )

  return {
    sitemaps,
    blocks: (path: string) => rules.find(rule => matchesPath(path, rule.pattern))?.allow === false
  }
}
