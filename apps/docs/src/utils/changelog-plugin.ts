import { type SatteriResolvedOptions, satteriHeadingIdsPlugin } from '@astrojs/markdown-satteri'

const packages = new URL('../../../../packages/', import.meta.url)
const packageIds = new Map([
  [new URL('astro-doctor/CHANGELOG.md', packages).pathname, 'astro-doctor'],
  [new URL('eslint-plugin-astro-doctor/CHANGELOG.md', packages).pathname, 'eslint-plugin'],
  [new URL('oxlint-config-astro-doctor/CHANGELOG.md', packages).pathname, 'oxlint-config'],
  [new URL('vscode-astro-doctor/CHANGELOG.md', packages).pathname, 'vscode-extension']
])

const headingTags = new Map([
  ['h1', 'p'],
  ['h2', 'h3'],
  ['h3', 'h4']
])

export const changelogPlugin: SatteriResolvedOptions['hastPlugins'][number] = ({ fileURL }) => {
  if (!fileURL) return

  const packageId = packageIds.get(fileURL.pathname)

  if (!packageId) return

  return [
    satteriHeadingIdsPlugin(),
    {
      name: 'package-changelog',
      element: {
        filter: [],
        visit(element, context) {
          const tagName = headingTags.get(element.tagName)
          const { id, href } = element.properties

          if (tagName) context.setField(element, 'tagName', tagName)
          if (element.tagName === 'h1') context.setProperty(element, 'className', ['changelog-source-title'])
          if (typeof id === 'string') context.setProperty(element, 'id', `${packageId}-${id}`)

          if (element.tagName !== 'a' || typeof href !== 'string') return

          if (/^https?:\/\//iu.test(href)) {
            context.setProperty(element, 'target', '_blank')
            context.setProperty(element, 'rel', ['noopener', 'noreferrer'])
            return
          }

          if (!href.startsWith('#') && !href.startsWith('.')) return

          const target = new URL(href, fileURL)
          const targetId = packageIds.get(target.pathname)

          if (targetId) {
            const fragment = target.hash ? `-${target.hash.slice(1)}` : ''

            context.setProperty(element, 'href', `#${targetId}${fragment}`)
          }
        }
      }
    }
  ]
}
