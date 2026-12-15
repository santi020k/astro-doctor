import type { Rule } from 'eslint'

import { RULE_DOCS_BASE_URL } from '../constants.js'
import { getCollectionReferences } from '../utils/get-collection-references.js'
import { getRouteExports } from '../utils/get-route-exports.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const isPageDeclaration = (call: Rule.Node): boolean => {
  const declaration = call.parent?.type === 'AwaitExpression' ? call.parent.parent : call.parent
  return declaration?.type === 'VariableDeclarator' && declaration.parent.parent?.type === 'Program'
}

export default createRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Avoid loading the same content collection twice in an Astro page',
      category: 'performance',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-collection-refetch`
    },
    messages: {
      collectionRefetch:
        'getStaticPaths() already loads "{{collection}}". Pass the needed data through props and read Astro.props on each page.',
      duplicateQuery:
        'This page already loads "{{collection}}". Reuse the first result instead of calling getCollection() again.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    const references = getCollectionReferences(context.sourceCode)
    if (!references.size) return {}

    const { staticPaths, onDemand } = getRouteExports(context.sourceCode)
    const pathCollections = new Set<string>()
    const pageCollections = new Set<string>()
    const pageQueries = new Map<Rule.Node, string>()

    return {
      CallExpression(node) {
        const { callee } = node
        const namespace =
          callee.type === 'MemberExpression' &&
          !callee.computed &&
          callee.property.type === 'Identifier' &&
          callee.property.name === 'getCollection'
        const identifier = namespace ? callee.object : callee
        if (identifier.type !== 'Identifier' || references.get(identifier) !== (namespace ? 'namespace' : 'named'))
          return

        const [argument, filter] = node.arguments
        if (!argument || filter) return
        if (argument.type !== 'Literal' && (argument.type !== 'TemplateLiteral' || argument.expressions.length)) return

        const collection = argument.type === 'Literal' ? argument.value : argument.quasis[0]?.value.cooked
        if (typeof collection !== 'string') return

        if (isPageDeclaration(node)) {
          if (pageCollections.has(collection)) {
            context.report({ node, messageId: 'duplicateQuery', data: { collection } })
            return
          }
          pageCollections.add(collection)
        }

        if (!staticPaths || onDemand) return
        if (context.sourceCode.getAncestors(node).includes(staticPaths)) pathCollections.add(collection)
        else if (context.sourceCode.getScope(node).type === 'module') pageQueries.set(node, collection)
      },
      'Program:exit'() {
        for (const [node, collection] of pageQueries) {
          if (pathCollections.has(collection))
            context.report({ node, messageId: 'collectionRefetch', data: { collection } })
        }
      }
    }
  }
})
