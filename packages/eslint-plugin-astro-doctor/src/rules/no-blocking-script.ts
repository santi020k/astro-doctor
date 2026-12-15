import { RULE_DOCS_BASE_URL } from '../constants.js'
import { reportAstroNode } from '../utils/astro-ast.js'
import { getBlockingScripts } from '../utils/get-blocking-scripts.js'
import { createRule, isAstroFile } from '../utils/rule.js'

export default createRule({
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    docs: {
      description: 'Identify external scripts that block HTML parsing',
      category: 'performance',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-blocking-script`
    },
    messages: {
      blockingScript:
        'This external script blocks HTML parsing. Check execution order before adding defer. ' +
        'If a later script depends on it, move both into the same deferred bundle.',
      addDefer: 'Add defer to run this script after HTML parsing.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    return {
      Program() {
        const { scripts, deferCandidate } = getBlockingScripts(context)
        for (const elementNode of scripts) {
          if (elementNode !== deferCandidate) {
            reportAstroNode(context, elementNode, 'blockingScript')
            continue
          }

          reportAstroNode(context, elementNode, 'blockingScript', [
            {
              messageId: 'addDefer',
              fix: fixer => fixer.insertTextAfterRange(elementNode.openingElement.name.range, ' defer')
            }
          ])
        }
      }
    }
  }
})
