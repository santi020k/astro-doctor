import { RULE_DOCS_BASE_URL } from '../constants.js'
import { forEachAstroElement } from '../utils/astro-ast.js'
import { getAstroAttribute } from '../utils/attribute.js'
import { createImageDimensionCheck } from '../utils/create-image-dimension-check.js'
import { getImageImportReferences } from '../utils/get-image-import-references.js'
import { getRuleOptions } from '../utils/get-rule-options.js'
import { isDimensionedSvg } from '../utils/is-dimensioned-svg.js'
import { isOptimizedImage } from '../utils/is-optimized-image.js'
import { isResponsiveImage } from '../utils/is-responsive-image.js'
import { createRule, isAstroFile } from '../utils/rule.js'

export default createRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Prefer <Image> or <Picture> from astro:assets for images that need optimization',
      category: 'performance',
      recommended: true,
      url: `${RULE_DOCS_BASE_URL}/use-astro-image`
    },
    messages: {
      useAstroImage: 'Use <Image> or <Picture> from astro:assets for build-time optimization.{{guidance}}'
    },
    schema: [
      {
        type: 'object',
        properties: {
          allowDimensionedSvg: { type: 'boolean', default: true },
          allowResponsive: { type: 'boolean', default: true },
          optimizedPaths: {
            type: 'array',
            items: { type: 'string', pattern: '^/[^/]' },
            uniqueItems: true
          },
          optimizedHelpers: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                from: { type: 'string', minLength: 1 },
                name: { type: 'string', minLength: 1 }
              },
              required: ['from', 'name'],
              additionalProperties: false
            },
            uniqueItems: true
          }
        },
        additionalProperties: false
      }
    ]
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    const options = getRuleOptions(context)
    const guidance =
      options.allowResponsive === false || options.allowDimensionedSvg === false
        ? ''
        : ' For manually optimized images, provide a width-based srcset with sizes, or explicit width and height for SVGs.'

    return {
      Program() {
        const { svgUrls, optimizedHelpers } = getImageImportReferences(context, options.optimizedHelpers)
        const isPositiveDimension = createImageDimensionCheck(context)

        forEachAstroElement(context, elementNode => {
          if (elementNode.name !== 'img') return

          const { attributes } = elementNode
          const source = getAstroAttribute(attributes, 'src')

          if (!source) return
          if (isOptimizedImage(source, options.optimizedPaths, optimizedHelpers)) return
          if (
            options.allowDimensionedSvg !== false &&
            isDimensionedSvg(source, attributes, svgUrls, isPositiveDimension)
          )
            return
          if (options.allowResponsive !== false && isResponsiveImage(attributes)) return

          context.report({ loc: elementNode.loc.start, messageId: 'useAstroImage', data: { guidance } })
        })
      }
    }
  }
})
