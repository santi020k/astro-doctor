import { RULE_DOCS_BASE_URL } from '../constants.js'
import { isContentGlob } from '../utils/is-content-glob.js'
import { createRule, isAstroFile } from '../utils/rule.js'

export default createRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Suggest content collections for glob imports of Markdown, MDX, and Markdoc files',
      category: 'best-practices',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/prefer-content-collections`
    },
    messages: {
      migrateAstroGlob:
        'Astro 6 removed Astro.glob(). Use getCollection() from "astro:content" for a collection or import.meta.glob() for direct file imports.',
      preferContentCollections:
        'This import.meta.glob() loads content files. Consider getCollection() for typed, validated frontmatter. ' +
        'Keep direct imports if you need Markdown module helpers such as rawContent() or compiledContent().'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    return {
      CallExpression(node) {
        const { callee } = node
        if (
          callee.type !== 'MemberExpression' ||
          callee.computed ||
          callee.property.type !== 'Identifier' ||
          callee.property.name !== 'glob'
        )
          return

        const { object } = callee
        const isAstroGlob = object.type === 'Identifier' && object.name === 'Astro'
        if (!isAstroGlob && (object.type !== 'MetaProperty' || object.meta.name !== 'import')) return

        const [argument] = node.arguments
        const patterns = argument?.type === 'ArrayExpression' ? argument.elements : [argument]
        const loadsContent = patterns.some(pattern =>
          pattern?.type === 'Literal'
            ? typeof pattern.value === 'string' && isContentGlob(pattern.value)
            : pattern?.type === 'TemplateLiteral' &&
              pattern.expressions.length === 0 &&
              isContentGlob(pattern.quasis[0]?.value.cooked ?? '')
        )
        if (!loadsContent) return

        context.report({ node, messageId: isAstroGlob ? 'migrateAstroGlob' : 'preferContentCollections' })
      }
    }
  }
})
