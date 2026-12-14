import type { LumenSearchProvider, LumenSearchResult, LumenSearchResults } from '@santi020k/lumen-astro/search-dialog'
import { normalizeLumenSearchResults } from '@santi020k/lumen-core'

let documents: LumenSearchResults | undefined

export const searchDocs: LumenSearchProvider = async (query, signal) => {
  if (!documents) {
    const response = await fetch('/search.json', { signal })

    if (!response.ok) throw new Error('Could not load the documentation index.')

    const index: unknown = await response.json()

    documents = normalizeLumenSearchResults(index, document.baseURI)
  }

  const terms = query.toLowerCase().split(/\s+/u)
  const titles: LumenSearchResult[] = []
  const descriptions: LumenSearchResult[] = []

  for (const entry of documents) {
    const title = entry.title.toLowerCase()
    const text = `${title} ${entry.description ?? ''}`.toLowerCase()

    if (terms.every(term => title.includes(term))) titles.push(entry)
    else if (terms.every(term => text.includes(term))) descriptions.push(entry)
  }

  return [...titles, ...descriptions]
}
