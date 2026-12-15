import rule from '../../src/rules/no-browser-globals-in-frontmatter.js'
import { frontmatter, ruleTester } from '../utils/frontmatter.js'

const width = 'const width = window.innerWidth'
const errors = [{ messageId: 'browserGlobal', data: { name: 'window' } }]

ruleTester.run('no-browser-globals-in-frontmatter', rule, {
  valid: [
    frontmatter('const window = { innerWidth: 200 }\nconst size = window.innerWidth'),
    frontmatter("import { document } from './dom'\nconst title = document.title"),
    frontmatter('const title = ({ document }) => document.title'),
    frontmatter('const state = { window: 2, document: 3 }\nconst size = state.window'),
    frontmatter('type Browser = typeof window'),
    frontmatter("if ('undefined' !== typeof window) { document.title = 'Hello' }"),
    frontmatter("if (typeof matchMedia === 'function') { matchMedia('screen') }"),
    frontmatter('if (globalThis.window) console.log(location.href)'),
    frontmatter('const supported = typeof document'),
    frontmatter(`if (typeof window !== 'undefined') { ${width} }`),
    frontmatter("const size = typeof window === 'undefined' ? 0 : window.innerWidth"),
    frontmatter("const size = typeof window !== 'undefined' && window.innerWidth"),
    frontmatter("const size = typeof window === 'undefined' || document.hidden"),
    frontmatter("if (typeof window !== 'undefined' && window.location) { document.title = 'Hello' }"),
    frontmatter("function title() { if (typeof document === 'undefined') return ''; return document.title }"),
    frontmatter('if (!import.meta.env.SSR) console.log(window.location)'),
    frontmatter('const title = import.meta.env.SSR ? null : document.title'),
    { code: '<script>document.title = window.location.href</script>', filename: 'test.astro' },
    { code: '<main>{window.location.href}</main>', filename: 'test.astro' },
    { ...frontmatter(width), filename: 'test.tsx' }
  ],
  invalid: [
    { ...frontmatter(width), errors: [{ ...errors[0], line: 2, column: 15 }] },
    { ...frontmatter(width), languageOptions: { globals: { window: 'readonly' } }, errors },
    { ...frontmatter(`if (typeof user !== 'undefined') { ${width} }`), errors },
    { ...frontmatter(`if (typeof window !== 'undefined' || showWidth) { ${width} }`), errors },
    { ...frontmatter(`if (typeof window === 'undefined') { ${width} }`), errors },
    { ...frontmatter(`if (import.meta.env.SSR) { ${width} }`), errors },
    { ...frontmatter('const { location } = window'), errors },
    { ...frontmatter('const host = window?.location.host'), errors },
    { ...frontmatter('const exists = typeof window.location'), errors },
    {
      ...frontmatter("const title = document.title\nconst saved = localStorage.getItem('theme')"),
      errors: [
        { messageId: 'browserGlobal', data: { name: 'document' } },
        { messageId: 'browserGlobal', data: { name: 'localStorage' } }
      ]
    }
  ]
})
