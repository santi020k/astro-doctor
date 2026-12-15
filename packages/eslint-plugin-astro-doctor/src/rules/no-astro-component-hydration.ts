import { RULE_DOCS_BASE_URL } from '../constants.js'
import { getAstroComponentElements } from '../utils/get-astro-component-elements.js'
import { createRule, isAstroFile } from '../utils/rule.js'

export default createRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow client hydration directives on imported .astro components',
      category: 'best-practices',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/no-astro-component-hydration`
    },
    messages: {
      astroComponentHydration:
        '<{{component}}> is an Astro component and cannot hydrate in the browser. Remove {{directive}} or move it to a framework component.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    return {
      Program() {
        for (const element of getAstroComponentElements(context)) {
          if (element.name.type !== 'JSXIdentifier') continue

          for (const attribute of element.attributes) {
            if (attribute.type === 'JSXSpreadAttribute' || attribute.name.type !== 'JSXNamespacedName') continue

            if (attribute.name.namespace.name !== 'client') continue

            context.report({
              loc: attribute.name.loc,
              messageId: 'astroComponentHydration',
              data: { component: element.name.name, directive: `client:${attribute.name.name.name}` }
            })
          }
        }
      }
    }
  }
})
