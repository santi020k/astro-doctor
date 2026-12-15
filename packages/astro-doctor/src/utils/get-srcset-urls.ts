export const getSrcsetUrls = (input: string): string[] => {
  const urls: string[] = []
  let remaining = input.trim()

  while (remaining) {
    const candidate = /^\S+/u.exec(remaining)?.[0]
    if (!candidate) break
    remaining = remaining.slice(candidate.length).trimStart()
    const url = candidate.replace(/,+$/u, '')
    if (url) urls.push(url)

    if (url !== candidate) continue
    const separator = remaining.indexOf(',')
    if (separator < 0) break
    remaining = remaining.slice(separator + 1).trimStart()
  }

  return urls
}
