import * as typescriptParser from '@typescript-eslint/parser'
import * as astroParser from 'astro-eslint-parser'
import { RuleTester } from 'eslint'
import { describe, test } from 'vitest'

import rule from '../../src/rules/no-conflicting-image-priority.js'

RuleTester.describe = describe
RuleTester.it = test

const ruleTester = new RuleTester({
  languageOptions: {
    parser: astroParser,
    parserOptions: { sourceType: 'module', parser: typescriptParser }
  }
})

const filename = 'test.astro'
const assetsImport = "---\nimport { Image, Picture as Art } from 'astro:assets'\n---\n"
const conflict = 'loading="lazy" fetchpriority="high"'
const messageId = 'conflictingImagePriority'

ruleTester.run('no-conflicting-image-priority', rule, {
  valid: [
    {
      code: `${assetsImport}<Image priority fetchpriority="high" /><Art loading="eager" fetchpriority="high" />`,
      filename
    },
    {
      code: `${assetsImport}<Image priority={isHero} fetchpriority="high" /><Art loading={mode} fetchpriority="high" />`,
      filename
    },
    { code: '<img loading="eager" fetchpriority="high" /><img fetchpriority="high" />', filename },
    { code: '<img loading="lazy" priority /><img loading="lazy" fetchpriority="low" />', filename },
    { code: '<img loading={mode} fetchpriority="high" /><img loading="lazy" fetchpriority={level} />', filename },
    { code: `<img ${conflict} {...attrs} /><source ${conflict} />`, filename },
    { code: `${assetsImport}<Image priority /><Art loading="lazy" priority={false} />`, filename },
    { code: `${assetsImport}<Image loading="lazy" priority fetchpriority="auto" />`, filename },
    { code: `${assetsImport}<Image loading="lazy" priority fetchpriority="low" />`, filename },
    { code: `${assetsImport}<Image loading="lazy" priority {fetchpriority} />`, filename },
    { code: '<img loading="lazy" fetchpriority="high" fetchPriority="auto" />', filename },
    { code: `${assetsImport}<Image loading="lazy" priority fetchpriority={level} />`, filename },
    {
      code: `${assetsImport}<Image loading="lazy" priority={isHero} /><Art loading="lazy" priority {...props} />`,
      filename
    },
    { code: `${assetsImport}{items.map(Image => <Image ${conflict} />)}<Art.Icon ${conflict} />`, filename },
    { code: `---\nimport { Image } from "./ui"\n---\n<Image ${conflict} /><Picture ${conflict} />`, filename },
    { code: `---\nimport type { Image } from "astro:assets"\n---\n<Image ${conflict} />`, filename },
    { code: `---\nimport { type Picture } from "astro:assets"\n---\n<Picture ${conflict} />`, filename },
    { code: `<img ${conflict} />`, filename: 'test.tsx' }
  ],
  invalid: [
    { code: `${assetsImport}<Image fetchpriority="high" />`, filename, errors: [{ messageId, line: 4, column: 8 }] },
    { code: `${assetsImport}<Art priority={false} fetchpriority="high" />`, filename, errors: [{ messageId }] },
    { code: `<img ${conflict} />`, filename, errors: [{ messageId, line: 1, column: 6 }] },
    {
      code: `${assetsImport}<Art priority="true" loading="lazy" fetchpriority={null} />`,
      filename,
      errors: [{ messageId }]
    },
    {
      code: '{enabled && <img loading={`lazy`} fetchPriority={"high"} />}',
      filename,
      errors: [{ messageId }]
    },
    {
      code: `${assetsImport}<Image priority loading="lazy" />\n<Art loading={'lazy'} priority={true} />`,
      filename,
      errors: [
        { messageId, line: 4, column: 17 },
        { messageId, line: 5 }
      ]
    },
    {
      code: `---\nimport { Image as Hero, Picture } from 'astro:assets'\n---\n<Hero ${conflict} />\n{show && <Picture ${conflict} />}`,
      filename,
      errors: [
        { messageId, line: 4 },
        { messageId, line: 5 }
      ]
    }
  ]
})
