import { type DefaultTreeAdapterTypes, parse } from 'parse5'

export const getHtmlElements = (html: string, sourceCodeLocationInfo = false): DefaultTreeAdapterTypes.Element[] => {
  const pending = [...parse(html, { sourceCodeLocationInfo }).childNodes].reverse()
  const elements: DefaultTreeAdapterTypes.Element[] = []

  while (pending.length) {
    const node = pending.pop()

    if (!node || !('tagName' in node)) continue
    elements.push(node)

    for (const child of node.childNodes.toReversed()) pending.push(child)
  }

  return elements
}
