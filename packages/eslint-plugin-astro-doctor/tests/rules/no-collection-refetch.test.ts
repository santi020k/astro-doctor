import rule from '../../src/rules/no-collection-refetch.js'
import { frontmatter, ruleTester } from '../utils/frontmatter.js'

const importCollection = "import { getCollection } from 'astro:content'"
const staticPaths = "export async function getStaticPaths() { return getCollection('blog') }"
const query = "const posts = await getCollection('blog')"
const page = `${importCollection}\n${staticPaths}`
const errors = [{ messageId: 'collectionRefetch', data: { collection: 'blog' } }]

ruleTester.run('no-collection-refetch', rule, {
  valid: [
    frontmatter(`${page}\nconst { posts } = Astro.props`),
    frontmatter(`import type { getCollection } from 'astro:content'\n${staticPaths}\n${query}`),
    frontmatter(`import { type getCollection, getEntry } from 'astro:content'\n${staticPaths}\n${query}`),
    frontmatter(`import { getEntry as getCollection } from 'astro:content'\n${staticPaths}\n${query}`),
    frontmatter(`${importCollection}\n${query}\nconst users = await getCollection('users')`),
    frontmatter(`${importCollection}\n${query}\nconst first = await getCollection('blog', takeFirst)`),
    frontmatter(`${importCollection}\nif (showPosts) { ${query} } else { ${query} }`),
    frontmatter(`${importCollection}\n${query}\nasync function load() { ${query} }`),
    frontmatter(`${page}\nconst authors = await getCollection('authors')`),
    frontmatter(`${page}\nconst posts = await getCollection(collectionName)`),
    frontmatter(`${page}\nconst posts = await getCollection('blog', post => post.data.published)`),
    frontmatter(`${page}\nasync function other() { ${query} }`),
    frontmatter(`${page}\nexport const prerender = false\n${query}`),
    frontmatter(
      `${importCollection}\nexport function getStaticPaths(getCollection) { return getCollection('blog') }\n${query}`
    ),
    frontmatter(`${importCollection}\nasync function getStaticPaths() { ${query} }\n${query}`),
    frontmatter(`import { getCollection } from './data'\n${staticPaths}\n${query}`),
    { ...frontmatter(`${page}\n${query}`), filename: 'test.tsx' }
  ],
  invalid: [
    {
      ...frontmatter(`${importCollection}\n${query}\nconst allPosts = await getCollection('blog')`),
      errors: [{ messageId: 'duplicateQuery', data: { collection: 'blog' }, line: 4 }]
    },
    { ...frontmatter(`${page}\n${query}`), errors: [{ ...errors[0], line: 4, column: 21 }] },
    { ...frontmatter(`${importCollection}\n${query}\n${staticPaths}`), errors },
    {
      ...frontmatter(`import { getCollection as load } from 'astro:content'
export const getStaticPaths = (async () => load('blog')) satisfies GetStaticPaths
const posts = await load('blog')`),
      errors
    },
    {
      ...frontmatter(`import * as content from 'astro:content'
export const getStaticPaths = async () => content.getCollection('blog')
const posts = await content.getCollection(\`blog\`)`),
      errors
    }
  ]
})
