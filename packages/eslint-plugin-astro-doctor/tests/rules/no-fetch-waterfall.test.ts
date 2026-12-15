import rule from '../../src/rules/no-fetch-waterfall.js'
import { frontmatter, ruleTester } from '../utils/frontmatter.js'

const firstRequest = "const posts = await fetch('/posts')"
const secondRequest = "const users = await fetch('/users')"
const sequence = `${firstRequest}\n${secondRequest}`
const errors = [{ messageId: 'fetchWaterfall' }]

ruleTester.run('no-fetch-waterfall', rule, {
  valid: [
    frontmatter(firstRequest),
    frontmatter(`${firstRequest}\nconst users = await fetch('/users').then(() => posts.url)`),
    frontmatter(`${firstRequest}\nconst next = await fetch(new Request('/posts', { method: 'POST' }))`),
    frontmatter(`${firstRequest}\nconst next = await fetch('/posts', { ...options })`),
    frontmatter(`${firstRequest}\nconst author = await fetch(posts.url)`),
    frontmatter(`${firstRequest}\nconst author = await fetch(\`/authors/\${posts.id}\`)`),
    frontmatter(`${firstRequest}\nconst author = await fetch('/authors', { headers: posts.headers })`),
    frontmatter("const { url } = await fetch('/posts')\nconst authors = await fetch(url)"),
    frontmatter(`const posts = await fetch('/posts', { method: 'POST' })\n${secondRequest}`),
    frontmatter(`${firstRequest}\nconst author = await fetch('/authors', options)`),
    frontmatter(`${firstRequest}\nif (posts.ok) { ${secondRequest} }`),
    frontmatter(`${firstRequest}\nlog(posts)\n${secondRequest}`),
    frontmatter(`import { fetch } from './client'\n${sequence}`),
    frontmatter(`async function load(fetch) { ${sequence} }`),
    frontmatter("const [posts, users] = await Promise.all([fetch('/posts'), fetch('/users')])"),
    frontmatter("const posts = fetch('/posts')\nconst users = fetch('/users')"),
    { code: `<script>${sequence}</script>`, filename: 'test.astro' },
    { ...frontmatter(sequence), filename: 'test.tsx' }
  ],
  invalid: [
    { ...frontmatter(sequence), errors: [{ messageId: 'fetchWaterfall', line: 3, column: 21 }] },
    { ...frontmatter("await fetch('/posts')\nawait fetch('/users')"), errors },
    {
      ...frontmatter(`const posts = await (await fetch('/posts')).json()
const users = await (await fetch('/users')).json()`),
      errors
    },
    { ...frontmatter(`async function load() { ${sequence} }`), errors },
    { ...frontmatter(`${firstRequest}\nconst users = await fetch(url, { method: 'GET' })`), errors },
    {
      ...frontmatter(`const posts = await fetch('/posts').then(response => response.json())
const users = await fetch('/users').then(response => response.json())`),
      errors
    },
    { ...frontmatter(`${sequence}\nconst authors = await fetch('/authors')`), errors: [...errors, ...errors] }
  ]
})
