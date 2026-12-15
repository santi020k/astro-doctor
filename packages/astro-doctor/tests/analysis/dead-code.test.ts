import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { analyzeDeadCode, formatDeadCode } from '../../src/analysis/dead-code.js'

describe('dead code analysis', () => {
  let directory: string

  const write = (file: string, contents = '') => {
    const path = join(directory, file)

    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, contents)
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'astro-doctor-unused-'))
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  test('walks pages, barrel exports, imports without extensions, cycles and client scripts', async () => {
    write(
      'src/pages/index.astro',
      `---
import Base from '../layouts/Base.astro'
import { Card } from '../components'
---
<Base><Card client:load /></Base>
<script>import '../client.js'</script>`
    )
    write('src/layouts/Base.astro', '<slot />')
    write('src/components/index.ts', 'export { default as Card } from "./Card"')
    write('src/components/Card.tsx', 'import photo from "../assets/photo.jpg?url"')
    write('src/assets/photo.jpg')
    write('src/client.ts', 'import "./components/Menu.vue"')
    write('src/components/Menu.vue', '<script>import "./Banner.svelte"</script>')
    write('src/components/Banner.svelte')
    write('src/components/Left.astro', '---\nimport Right from "./Right.astro"\n---')
    write('src/components/Right.astro', '---\nimport Left from "./Left.astro"\n---')
    write('src/layouts/Unused.astro')
    write('src/assets/unused.jpg')

    const result = await analyzeDeadCode(directory)

    expect(result).toMatchObject({
      entryCount: 1,
      candidateCount: 9,
      dynamicFiles: [],
      unused: [
        { filePath: 'src/assets/unused.jpg', kind: 'asset' },
        { filePath: 'src/components/Left.astro', kind: 'component' },
        { filePath: 'src/components/Right.astro', kind: 'component' },
        { filePath: 'src/layouts/Unused.astro', kind: 'layout' }
      ]
    })
    expect(formatDeadCode(result)).toContain('src/layouts/Unused.astro')
    expect(JSON.stringify(result)).not.toContain(directory)
    expect(existsSync(join(directory, 'src/assets/unused.jpg'))).toBe(true)
  })

  test('resolves JSONC paths, static glob arrays and exclusions against project files', async () => {
    write(
      'tsconfig.json',
      '{"compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"], "shell": ["src/layouts/Shell.astro"] }, }, }'
    )
    write(
      'src/pages/index.astro',
      `---
import Shell from 'shell'
const widgets = import.meta.glob(['@/components/**/*.astro', '!@/components/Draft.astro'], {eager:true})
const photos = Astro.glob('../assets/**/*.{png,jpg}')
const Header = await import('@/components/Header.tsx')
---
<Shell />`
    )
    write('src/layouts/Shell.astro')
    write('src/components/sub/Card.astro')
    write('src/components/Header.tsx')
    write('src/components/Draft.astro')
    write('src/assets/photo.png')
    write('src/assets/photo.jpg')
    write('src/assets/old.webp')

    expect((await analyzeDeadCode(directory)).unused).toEqual([
      { filePath: 'src/assets/old.webp', kind: 'asset' },
      { filePath: 'src/components/Draft.astro', kind: 'component' }
    ])
  })

  test('follows markdown layouts, local images, CSS URLs and public URLs with base paths', async () => {
    write('astro.config.mjs', 'export default { base: "/blog/" }')
    write('src/pages/story.md', '---\nlayout: ../layouts/Post.astro\n---\n![Tree](../assets/tree.png)')
    write(
      'src/layouts/Post.astro',
      `---
import '../styles/story.css'
---
<img src="/blog/photo.jpg?v=2" srcset="/one.jpg 1x, /two.jpg 2x" />
<style>div {background: url(/bg.webp)}</style>`
    )
    write('src/styles/story.css', '@font-face { src: url(../assets/title.woff2) }')
    write('src/assets/title.woff2')
    write('src/assets/tree.png')
    write('public/photo.jpg')
    write('public/one.jpg')
    write('public/two.jpg')
    write('public/bg.webp')
    write('public/favicon.ico')
    write('public/unused.svg')

    expect((await analyzeDeadCode(directory)).unused).toEqual([{ filePath: 'public/unused.svg', kind: 'asset' }])
  })

  test('follows unquoted content references, local public images and hash aliases', async () => {
    write('jsconfig.json', JSON.stringify({ compilerOptions: { paths: { '#ui/*': ['./src/components/*'] } } }))
    write('src/pages/index.astro', '---\nimport Card from "#ui/Card.astro"\n---\n<img src="./logo.png" />')
    write('src/content/posts/article.md', '---\ncover: ../../assets/cover.png\n---')
    write('src/components/Card.astro')
    write('src/assets/cover.png')
    write('public/logo.png')

    expect((await analyzeDeadCode(directory)).unused).toEqual([])
  })

  test('honors configured directories and entry points without executing Astro configuration', async () => {
    write(
      'astro.config.ts',
      'throw new Error("Do not execute")\nexport default defineConfig({ srcDir: "./app", publicDir: "./static", fetchFile: "./entry.ts" })'
    )
    write('app/pages/index.astro', '<div/>')
    write('app/middleware/index.ts', 'import "../components/Auth.astro"')
    write('app/entry.ts', 'import "./components/Endpoint.astro"')
    write('app/actions/index.ts', 'import "../components/Form.astro"')
    write('app/content/posts/one.mdx', 'import Cover from "../../components/Cover.astro"')
    write('app/content.config.ts', 'import "./assets/image.png"')
    write('app/assets/image.png')
    write('app/components/Auth.astro')
    write('app/components/Endpoint.astro')
    write('app/components/Form.astro')
    write('app/components/Cover.astro')
    write('static/unused.webp')
    write('src/components/Other.astro')

    expect((await analyzeDeadCode(directory)).unused).toEqual([{ filePath: 'static/unused.webp', kind: 'asset' }])
  })

  test('tracks interpolated imports and reports unresolved references without leaking input', async () => {
    write(
      'src/pages/index.astro',
      [
        '---',
        `const view = await import(\`../components/\${slug}.astro\`)`,
        'const extension = await import(moduleName)',
        '---',
        `<img src={\`/icons/\${name}.svg\`} />`
      ].join('\n')
    )
    write('src/components/Article.astro')
    write('public/icons/used.svg')
    write('src/assets/unused.svg')

    const report = await analyzeDeadCode(directory)
    expect(report.dynamicFiles).toEqual(['src/pages/index.astro'])
    expect(report.unused).toEqual([{ filePath: 'src/assets/unused.svg', kind: 'asset' }])
    expect(formatDeadCode(report)).toContain('src/pages/index.astro')
    expect(formatDeadCode(report)).not.toContain('moduleName')
  })

  test('ignores generated output, excluded files, symlinks and commented imports', async () => {
    write(
      'src/pages/index.astro',
      '---\n// import Old from "../components/Old.astro"\n---\n<!-- <img src="/old.jpg" /> -->'
    )
    write('src/components/Old.astro')
    write('src/components/ignored/Example.astro')
    write('src/components/node_modules/Other.astro')
    write('src/components/dist/Generated.astro')
    write('public/old.jpg')
    symlinkSync(join(directory, 'src/pages/index.astro'), join(directory, 'src/components/link.astro'))
    expect((await analyzeDeadCode(directory, ['src/components/ignored/**'])).unused).toEqual([
      { filePath: 'public/old.jpg', kind: 'asset' },
      { filePath: 'src/components/Old.astro', kind: 'component' }
    ])
  })

  test('reads template assets and script imports without treating comments as references', async () => {
    write('src/pages/index.ts', 'import "../components/Card.vue"')
    write(
      'src/components/Card.vue',
      [
        '<template><img src=/cover.png><!-- <img src="/hidden.png"> --></template>',
        '<style>/* url(/draft.png) */ .icon { background: url(/icon.png) }</style>',
        '<script setup lang="ts">',
        '// import "./Old.astro"',
        'const cards = import.meta.glob("./cards/*.astro")',
        'const current = import(selected)',
        '</SCRIPT >'
      ].join('\n')
    )
    write('src/components/cards/Active.astro')
    write('src/components/Old.astro')
    write('public/cover.png')
    write('public/hidden.png')
    write('public/draft.png')
    write('public/icon.png')

    const report = await analyzeDeadCode(directory)

    expect(report.dynamicFiles).toEqual(['src/components/Card.vue'])
    expect(report.unused.map(file => file.filePath)).toEqual([
      'public/draft.png',
      'public/hidden.png',
      'src/components/Old.astro'
    ])
  })

  test('reports skipped templates separately and ignores interpolated site links', async () => {
    write('src/pages/broken.astro', '<section title={{')
    write('src/pages/index.astro', `<a href={\`/blog/\${post.slug}\`}>Story</a>`)
    write('src/components/Draft.astro')

    const result = await analyzeDeadCode(directory)
    expect(result.dynamicFiles).toEqual([])
    expect(result.skippedFiles).toEqual(['src/pages/broken.astro'])
    expect(formatDeadCode(result)).toContain('src/pages/broken.astro')
  })

  test('recognizes package entry points and local assets at a project root source directory', async () => {
    write('astro.config.ts', 'export default { srcDir: "." }')
    write('pages/index.astro', '---\nimport Icon from "../components/Icon.astro"\n---')
    write('components/Icon.astro')
    write('components/Detached.astro')
    write('layouts/Sidebar.astro')
    write('package.json', JSON.stringify({ exports: { './layouts/*': './layouts/*.astro' } }))

    expect((await analyzeDeadCode(directory)).unused).toEqual([
      { filePath: 'components/Detached.astro', kind: 'component' }
    ])
  })

  test('protects package exports and avoids listing every file when no roots exist', async () => {
    write('src/components/Button.astro')
    write('src/components/Legacy.astro')

    const empty = await analyzeDeadCode(directory)
    expect(empty.entryCount).toBe(0)
    expect(empty.unused).toEqual([])
    expect(formatDeadCode(empty)).toContain('No entry points')

    write('package.json', JSON.stringify({ exports: { './button': './src/components/Button.astro' } }))
    expect((await analyzeDeadCode(directory)).unused).toEqual([
      { filePath: 'src/components/Legacy.astro', kind: 'component' }
    ])
  })
})
