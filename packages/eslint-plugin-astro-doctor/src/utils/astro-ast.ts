import type { AST } from 'astro-eslint-parser'
import type { Rule } from 'eslint'

import { ESLINT_ENTER_PHASE, ESLINT_VISIT_STEP_KIND } from '../constants.js'
import { getStaticJsxAttributeValue } from './get-static-jsx-attribute-value.js'
import { isJsxOpeningElement } from './is-jsx-opening-element.js'

export interface AstroAttributeNode {
  readonly name: string
  readonly expression?: AST.JSXExpression['expression']
  readonly staticValue: unknown
  readonly loc: AST.SourceLocation
}

export interface AstroElementNode {
  readonly name: string
  readonly attributes: readonly AstroAttributeNode[]
  readonly openingElement: AST.JSXOpeningElement
  readonly loc: AST.SourceLocation
}

const elementsBySource = new WeakMap<Rule.RuleContext['sourceCode'], readonly AstroElementNode[]>()

const getAttributes = (context: Rule.RuleContext, element: AST.JSXOpeningElement): readonly AstroAttributeNode[] => {
  const attributes: AstroAttributeNode[] = []

  for (const attribute of element.attributes) {
    if (attribute.type === 'JSXSpreadAttribute') continue

    const { value } = attribute

    attributes.push({
      name: context.sourceCode.text.slice(...attribute.name.range),
      expression: value && 'expression' in value ? value.expression : undefined,
      staticValue: getStaticJsxAttributeValue(value),
      loc: attribute.loc
    })
  }

  return attributes
}

const getElements = (context: Rule.RuleContext): readonly AstroElementNode[] => {
  const { sourceCode } = context
  const cached = elementsBySource.get(sourceCode)

  if (cached) return cached

  const elements: AstroElementNode[] = []

  for (const step of sourceCode.traverse()) {
    if (step.kind !== ESLINT_VISIT_STEP_KIND || step.phase !== ESLINT_ENTER_PHASE) continue

    const element = step.target

    if (!isJsxOpeningElement(element)) continue

    elements.push({
      name: sourceCode.text.slice(...element.name.range),
      attributes: getAttributes(context, element),
      openingElement: element,
      loc: element.loc
    })
  }

  elementsBySource.set(sourceCode, elements)
  return elements
}

export const forEachAstroElement = (
  context: Rule.RuleContext,
  visitor: (elementNode: AstroElementNode) => void
): void => {
  for (const elementNode of getElements(context)) visitor(elementNode)
}

export const forEachAstroAttribute = (
  context: Rule.RuleContext,
  visitor: (attributeNode: AstroAttributeNode, elementNode: AstroElementNode) => void
): void => {
  for (const elementNode of getElements(context)) {
    for (const attributeNode of elementNode.attributes) visitor(attributeNode, elementNode)
  }
}

export const reportAstroNode = (
  context: Rule.RuleContext,
  node: AstroElementNode | AstroAttributeNode,
  messageId: string,
  suggest?: Rule.SuggestionReportDescriptor[]
): void => {
  context.report({ loc: node.loc.start, messageId, ...(suggest === undefined ? {} : { suggest }) })
}
