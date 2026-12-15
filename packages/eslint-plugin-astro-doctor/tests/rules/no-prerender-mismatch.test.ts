import rule from '../../src/rules/no-prerender-mismatch.js'
import { frontmatter, ruleTester } from '../utils/frontmatter.js'

const staticPaths = 'export async function getStaticPaths() { return [] }'
const onDemand = 'export const prerender = false'
const errors = [{ messageId: 'prerenderMismatch' }]

ruleTester.run('no-prerender-mismatch', rule, {
  valid: [
    frontmatter(staticPaths),
    frontmatter(onDemand),
    frontmatter(`${staticPaths}\nexport const prerender = true`),
    frontmatter(`${staticPaths}\nconst prerender = false`),
    frontmatter(`${staticPaths}\nexport const prerender = shouldPrerender`),
    frontmatter(`${onDemand}\nfunction getStaticPaths() { return [] }`),
    frontmatter(`${onDemand}\nexport type { getStaticPaths } from './types'`),
    frontmatter(`${onDemand}\nexport { type getStaticPaths } from './types'`),
    { ...frontmatter(`${onDemand}\n${staticPaths}`), filename: 'test.tsx' }
  ],
  invalid: [
    {
      ...frontmatter(`${onDemand}\n${staticPaths}`),
      errors: [{ messageId: 'prerenderMismatch', line: 3, column: 23 }]
    },
    { ...frontmatter(`export const getStaticPaths = async () => []\n${onDemand}`), errors },
    { ...frontmatter(`${onDemand}\nexport { routes as getStaticPaths } from './routes'`), errors },
    { ...frontmatter(`${staticPaths}\nconst dynamic = false\nexport { dynamic as prerender }`), errors }
  ]
})
