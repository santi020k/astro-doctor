import type { AST } from 'eslint'

import { RULE_DOCS_BASE_URL } from '../constants.js'
import { getAwaitedFetch } from '../utils/get-awaited-fetch.js'
import { getGlobalReferences } from '../utils/get-global-references.js'
import { createRule, isAstroFile } from '../utils/rule.js'

const FETCH_GLOBALS = new Set(['fetch'])

export default createRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Avoid sequential awaits for independent fetch requests in Astro frontmatter',
      category: 'performance',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-fetch-waterfall`
    },
    messages: {
      fetchWaterfall:
        'This fetch waits for the preceding request. If the requests are independent, start them together with Promise.all().'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    const globalFetch = getGlobalReferences(context.sourceCode, FETCH_GLOBALS)
    if (!globalFetch.size) return {}

    let inTemplate = false
    const checkStatements = ({ body }: Pick<AST.Program, 'body'>) => {
      if (inTemplate) return

      let previous: AST.Program['body'][number] | undefined

      for (const statement of body) {
        const current = getAwaitedFetch(statement, globalFetch)

        if (previous && current) {
          const range = current.expression.range
          const dependent = context.sourceCode
            .getDeclaredVariables(previous)
            .some(variable =>
              variable.references.some(
                ({ identifier }) =>
                  range && identifier.range && identifier.range[0] >= range[0] && identifier.range[1] <= range[1]
              )
            )
          if (!dependent) context.report({ node: current.request, messageId: 'fetchWaterfall' })
        }

        previous = current ? statement : undefined
      }
    }

    return {
      Program: checkStatements,
      BlockStatement: checkStatements,
      AstroFragment() {
        inTemplate = true
      }
    }
  }
})
