import * as typescriptParser from '@typescript-eslint/parser'
import * as astroParser from 'astro-eslint-parser'
import { RuleTester } from 'eslint'
import { describe, test } from 'vitest'

RuleTester.describe = describe
RuleTester.it = test

export const ruleTester = new RuleTester({
  languageOptions: {
    parser: astroParser,
    parserOptions: { sourceType: 'module', parser: typescriptParser }
  }
})

export const frontmatter = (source: string) => ({
  code: `---\n${source}\n---\n<main />`,
  filename: 'src/pages/[slug].astro'
})
