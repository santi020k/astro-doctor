import { createHash } from 'node:crypto'

import { type ParseTemplateResult, parseTemplate } from 'astro-eslint-parser'

import { MIN_DUPLICATE_TEMPLATE_ELEMENTS } from '../constants.js'

interface TemplateElement {
  readonly node: Extract<ParseTemplateResult['result']['ast']['body'][number], { type: 'JSXElement' }>
  readonly tag: string
  readonly parent?: TemplateElement
  elementCount: number
  hasContent: boolean
  digest: string
}

interface TemplateSubtree {
  readonly digest: string
  readonly parentDigest?: string
  readonly elementCount: number
  readonly line: number
  readonly column: number
}

const EXCLUDED_TAGS = new Set(['head', 'pre', 'script', 'style', 'svg', 'textarea'])
const DOCUMENT_TAGS = new Set(['html', 'body'])

const isElement = (node: { readonly type: unknown }): node is TemplateElement['node'] => node.type === 'JSXElement'

export const getTemplateSubtrees = (source: string): TemplateSubtree[] => {
  const parsed = parseTemplate(source)
  const elements = new Map<number, TemplateElement>()
  const readText = (node: { start: number; end: number }): string => source.slice(node.start, node.end)

  parsed.walk(parsed.result.ast, (node, parents, context) => {
    if (node.type === 'AstroFrontmatter') context.skipChildren()
    if (!isElement(node)) return

    const { name, attributes } = node.openingElement
    const tag = readText(name)

    if (
      EXCLUDED_TAGS.has(tag) ||
      attributes.some(attribute => attribute.type === 'JSXAttribute' && readText(attribute.name) === 'is:raw')
    ) {
      context.skipChildren()

      return
    }

    const parent = parents.find(isElement)

    elements.set(node.start, {
      node,
      tag,
      parent: parent && elements.get(parent.start),
      elementCount: 1,
      hasContent: attributes.length > 0 || /^[A-Z]/u.test(tag),
      digest: ''
    })
  })

  for (const element of [...elements.values()].reverse()) {
    const { node, parent, tag } = element

    const attributes = node.openingElement.attributes.map(attribute => {
      if (attribute.type === 'JSXSpreadAttribute') return [attribute.type, readText(attribute.argument)]

      const { name, value } = attribute

      return [
        readText(name),
        value?.type,
        value?.type === 'Literal' ? value.value : value && readText(value.expression)
      ]
    })

    const children: string[][] = []

    for (const child of node.children) {
      if (child.type === 'AstroComment') continue

      if (child.type === 'JSXElement') {
        children.push([child.type, elements.get(child.start)?.digest ?? readText(child)])

        continue
      }

      const content = child.type === 'JSXExpressionContainer' ? readText(child.expression) : readText(child).trim()

      if (!content) continue

      element.hasContent = true
      children.push([child.type, content])
    }

    element.digest = createHash('sha256')
      .update(JSON.stringify([tag, attributes, children]))
      .digest('hex')

    if (parent) {
      parent.elementCount += element.elementCount
      parent.hasContent ||= element.hasContent
    }
  }

  const subtrees: TemplateSubtree[] = []

  for (const element of elements.values()) {
    if (
      !element.hasContent ||
      element.elementCount < MIN_DUPLICATE_TEMPLATE_ELEMENTS ||
      DOCUMENT_TAGS.has(element.tag)
    ) {
      continue
    }

    const { line, column } = parsed.getLocFromIndex(element.node.start)

    subtrees.push({
      digest: element.digest,
      parentDigest: element.parent?.digest,
      elementCount: element.elementCount,
      line,
      column: column + 1
    })
  }

  return subtrees
}
