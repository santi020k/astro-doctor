import * as typescriptParser from '@typescript-eslint/parser'
import * as astroParser from 'astro-eslint-parser'
import { RuleTester } from 'eslint'
import { describe, test } from 'vitest'

import rule from '../../src/rules/no-astro-component-hydration.js'

RuleTester.describe = describe
RuleTester.it = test

const ruleTester = new RuleTester({
  languageOptions: {
    parser: astroParser,
    parserOptions: {
      sourceType: 'module',
      parser: typescriptParser
    }
  }
})

const filename = 'test.astro'
const headerImport = "---\nimport Header from './Header.astro'\n---\n"

ruleTester.run('no-astro-component-hydration', rule, {
  valid: [
    { code: `${headerImport}<Header /><Header server:defer /><Header class:list={classes} />`, filename },
    { code: "---\nimport Counter from './Counter.tsx'\n---\n<Counter client:load />", filename },
    { code: "---\nimport { Counter } from './Widgets.astro'\n---\n<Counter client:idle />", filename },
    { code: "---\nimport type Header from './Header.astro'\n---\n<Header client:visible />", filename },
    { code: "---\nimport Header from './Header.astro?raw'\n---\n<Header client:load />", filename },
    { code: `${headerImport}{widgets.map(Header => <Header client:load />)}`, filename },
    { code: `${headerImport}<Header.Button client:visible /><Other client:idle />`, filename },
    { code: `${headerImport}<Header client:load />`, filename: 'test.tsx' }
  ],
  invalid: [
    {
      code: `${headerImport}<Header client:load />`,
      filename,
      errors: [
        {
          messageId: 'astroComponentHydration',
          line: 4,
          column: 9,
          data: { component: 'Header', directive: 'client:load' }
        }
      ]
    },
    {
      code: `---
import { default as Heading } from '@/components/Title.astro'
---
{show && <Heading client:idle />}
{widgets.map(Heading => <Heading client:visible />)}
<Heading client:media="(max-width: 640px)" />`,
      filename,
      errors: [
        { messageId: 'astroComponentHydration', line: 4 },
        { messageId: 'astroComponentHydration', line: 6 }
      ]
    },
    {
      code: `${headerImport}<Header client:visible /><Header client:only="react" /><Header client:click />`,
      filename,
      errors: [
        { messageId: 'astroComponentHydration' },
        { messageId: 'astroComponentHydration' },
        { messageId: 'astroComponentHydration' }
      ]
    }
  ]
})
