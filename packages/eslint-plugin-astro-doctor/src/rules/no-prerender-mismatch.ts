import { RULE_DOCS_BASE_URL } from '../constants.js'
import { getRouteExports } from '../utils/get-route-exports.js'
import { createRule, isAstroFile } from '../utils/rule.js'

export default createRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow getStaticPaths() on pages that explicitly disable prerendering',
      category: 'best-practices',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-prerender-mismatch`
    },
    messages: {
      prerenderMismatch:
        'Astro ignores getStaticPaths() when prerender is false. Enable prerendering or use Astro.params for on-demand routes.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    return {
      Program() {
        const { staticPaths, onDemand } = getRouteExports(context.sourceCode)

        if (!staticPaths || !onDemand) return

        context.report({
          node: ('id' in staticPaths && staticPaths.id) || staticPaths,
          messageId: 'prerenderMismatch'
        })
      }
    }
  }
})
