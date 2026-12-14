import { CATEGORY_LABELS, RULE_BY_SLUG } from '@/data/rules'

import manifest from '../../public/og/manifest.json'

export const GET = (): Response =>
  Response.json(
    Object.values(manifest.routes)
      .filter(route => route.pathname.startsWith('/docs/'))
      .map(({ title, description, pathname }) => {
        const rule = RULE_BY_SLUG[title]

        return {
          href: pathname,
          title,
          description: rule ? `${CATEGORY_LABELS[rule.category]} · ${rule.description}` : description
        }
      })
  )
