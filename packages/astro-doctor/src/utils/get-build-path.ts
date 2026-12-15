export const getBuildPath = (url: URL, base: string, files: ReadonlySet<string>): string | undefined => {
  if (/%(?:2f|5c)/iu.test(url.pathname)) return undefined
  let path: string

  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    return undefined
  }

  if (path === base.slice(0, -1)) path = base
  if (!path.startsWith(base)) return undefined

  const relative = path.slice(base.length)
  if (!relative) return files.has('index.html') ? 'index.html' : undefined
  if (files.has(relative)) return relative

  const directory = relative.endsWith('/') ? relative : `${relative}/`
  const index = `${directory}index.html`

  if (files.has(index)) return index
  const flat = `${directory.slice(0, -1)}.html`
  return files.has(flat) ? flat : undefined
}
