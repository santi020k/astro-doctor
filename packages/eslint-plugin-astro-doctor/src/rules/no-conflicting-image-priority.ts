import type { AST } from 'astro-eslint-parser'

import { RULE_DOCS_BASE_URL } from '../constants.js'
import { getAstroComponentElements } from '../utils/get-astro-component-elements.js'
import { getStaticJsxAttributeValue } from '../utils/get-static-jsx-attribute-value.js'
import { isJsxOpeningElement } from '../utils/is-jsx-opening-element.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const IMAGE_ATTRIBUTES = new Set(['loading', 'fetchpriority', 'priority'])

export default createRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Avoid combining lazy loading with high fetch priority on images',
      category: 'performance',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-conflicting-image-priority`
    },
    messages: {
      conflictingImagePriority:
        'Lazy loading can delay a high-priority image. Load it eagerly if it is above the fold, or remove the high priority if it can wait.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    const imageElements = new Set<AST.JSXOpeningElement>()

    return {
      Program() {
        for (const element of getAstroComponentElements(context, 'astro:assets')) imageElements.add(element)
      },
      JSXOpeningElement(element: unknown) {
        if (!isJsxOpeningElement(element) || element.name.type !== 'JSXIdentifier') return

        const isAsset = imageElements.has(element)

        if (!isAsset && element.name.name !== 'img') return

        const attributes = new Map<string, unknown>()
        let loadingLocation: AST.SourceLocation | undefined
        let fetchPriorityLocation: AST.SourceLocation | undefined

        for (const attribute of element.attributes) {
          if (attribute.type === 'JSXSpreadAttribute') return
          if (attribute.name.type !== 'JSXIdentifier') continue

          const name = attribute.name.name.toLowerCase()

          if (!IMAGE_ATTRIBUTES.has(name)) continue
          if (attributes.has(name)) return

          const value = getStaticJsxAttributeValue(attribute.value)

          attributes.set(name, typeof value === 'string' ? value.toLowerCase() : value)

          if (name === 'loading') loadingLocation = attribute.loc
          if (name === 'fetchpriority') fetchPriorityLocation = attribute.loc
        }

        const loading = attributes.get('loading')
        const priority = attributes.get('priority')
        const fetchPriority = attributes.get('fetchpriority')
        const defaultPriority = !attributes.has('priority') || priority === false || priority === null
        const defaultsToLazy = isAsset && defaultPriority && (!loadingLocation || loading === null)
        const defaultsToHigh =
          isAsset && (priority === true || priority === 'true') && (!fetchPriorityLocation || fetchPriority === null)

        if (loading !== 'lazy' && !defaultsToLazy) return
        if (fetchPriority !== 'high' && !defaultsToHigh) return

        const location = loadingLocation ?? fetchPriorityLocation

        if (location) context.report({ loc: location, messageId: 'conflictingImagePriority' })
      }
    }
  }
})
