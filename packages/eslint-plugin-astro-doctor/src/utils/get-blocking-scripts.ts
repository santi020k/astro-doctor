import type { Rule } from 'eslint'

import type { AstroAttributeNode, AstroElementNode } from './astro-ast.js'
import { forEachAstroElement } from './astro-ast.js'
import { getAstroAttribute, getAstroAttributeValue, hasAstroAttribute } from './attribute.js'

const CLASSIC_SCRIPT_TYPE =
  /^(?:(?:application|text)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript))$/iu

const enabled = (attribute: AstroAttributeNode | undefined): boolean =>
  attribute !== undefined && attribute.staticValue !== false && attribute.staticValue !== null

export const getBlockingScripts = (context: Rule.RuleContext) => {
  const scripts: AstroElementNode[] = []
  let deferred = false
  let deferCandidate: AstroElementNode | undefined

  forEachAstroElement(context, elementNode => {
    if (elementNode.name !== 'script') return

    const { attributes, openingElement } = elementNode
    const scriptType = getAstroAttributeValue(attributes, 'type')?.trim().toLowerCase()
    const source = getAstroAttribute(attributes, 'src')
    const asynchronous = getAstroAttribute(attributes, 'async')
    const defer = getAstroAttribute(attributes, 'defer')
    const processed = source
      ? openingElement.attributes.length === 1 &&
        typeof source.staticValue === 'string' &&
        /^\.{1,2}\//u.test(source.staticValue)
      : !openingElement.attributes.length

    if (processed || scriptType === 'module') {
      if (!enabled(asynchronous)) deferred = true
      return
    }
    if (scriptType && !CLASSIC_SCRIPT_TYPE.test(scriptType)) return

    if (source) {
      if (enabled(asynchronous)) return
      if (enabled(defer)) {
        deferred = true
        return
      }
      scripts.push(elementNode)
      deferCandidate = deferred || defer || asynchronous ? undefined : elementNode
    } else if (
      openingElement.parent?.children.length ||
      hasAstroAttribute(attributes, 'set:html') ||
      hasAstroAttribute(attributes, 'set:text')
    ) {
      deferCandidate = undefined
    }
  })

  return { scripts, deferCandidate }
}
