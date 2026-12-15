import rule from '../../src/rules/prefer-content-collections.js'
import { frontmatter, ruleTester } from '../utils/frontmatter.js'

const collectionAdvice = [{ messageId: 'preferContentCollections' }]
const migrationAdvice = [{ messageId: 'migrateAstroGlob' }]

ruleTester.run('astro-doctor/prefer-content-collections', rule, {
  valid: [
    frontmatter("import { getCollection } from 'astro:content'\nconst posts = await getCollection('blog')"),
    frontmatter("const images = import.meta.glob('../assets/**/*.png')"),
    frontmatter("const assets = Astro.glob('../assets/*.{png,jpg}')"),
    frontmatter("const scripts = import.meta.glob('./*.md.js')"),
    frontmatter("const styles = import.meta.glob('./*.md.css')"),
    frontmatter("const styles = import.meta.glob('./*.{md,mdx}.css')"),
    frontmatter("const assets = import.meta.glob('../{md,mdx}/**/*.js')"),
    frontmatter("const styles = import.meta.glob('./*.{css,mdx.js}')"),
    frontmatter("const assets = import.meta.glob(['./*', '!./*.md'])"),
    frontmatter('const posts = import.meta.glob(pattern)'),
    frontmatter("const files = import.meta[glob]('./*.md')"),
    frontmatter("const posts = other.glob('./*.md')"),
    { ...frontmatter("const posts = await Astro.glob('../content/**/*.md')"), filename: 'test.js' }
  ],
  invalid: [
    { ...frontmatter("const posts = await Astro.glob('../content/**/*.md')"), errors: migrationAdvice },
    { ...frontmatter("const all = await Astro.glob('./**/*.mdx')"), errors: migrationAdvice },
    { ...frontmatter("const posts = Astro.glob('../content/**/*.md')"), errors: migrationAdvice },
    { ...frontmatter("const posts = import.meta.glob('../content/**/*.md')"), errors: collectionAdvice },
    { ...frontmatter("const docs = import.meta.glob('./**/*.{md,mdx}')"), errors: collectionAdvice },
    { ...frontmatter("const posts = import.meta.glob('./**/*.{js,mdoc,png}')"), errors: collectionAdvice },
    { ...frontmatter("const posts = import.meta.glob(['./*.js', './*.mdx'])"), errors: collectionAdvice },
    { ...frontmatter('const posts = import.meta.glob(`./*.mdoc`)'), errors: collectionAdvice },
    {
      ...frontmatter(
        "const bodies = import.meta.glob<MarkdownInstance<Record<string, never>>>('../../blog/*.md', { eager: true })"
      ),
      errors: collectionAdvice
    }
  ]
})
