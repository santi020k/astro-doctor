import * as astroParser from 'astro-eslint-parser'
import { RuleTester } from 'eslint'
import { describe, test } from 'vitest'

import rule from '../../src/rules/no-unprocessed-script-surprises.js'

RuleTester.describe = describe
RuleTester.it = test

const ruleTester = new RuleTester({
  languageOptions: {
    parser: astroParser,
    parserOptions: {
      sourceType: 'module'
    }
  }
})

ruleTester.run('no-unprocessed-script-surprises', rule, {
  valid: [
    {
      code: '<script define:vars={{ theme }}>document.documentElement.dataset.theme = theme</script>',
      filename: 'test.astro'
    },
    {
      code: `---
---
<script>console.log('bundled')</script>`,
      filename: 'test.astro'
    },
    {
      code: `---
---
<script src="../scripts/local.ts"></script>`,
      filename: 'test.astro'
    },
    {
      code: `---
---
<script is:inline>document.documentElement.dataset.theme = 'dark'</script>`,
      filename: 'test.astro'
    },
    {
      code: `---
const structuredData = JSON.stringify({ '@context': 'https://schema.org' })
---
<script type="application/ld+json" set:html={structuredData}></script>`,
      filename: 'test.astro'
    },
    {
      code: "<script is:inline>console.log('ignored')</script>",
      filename: 'test.html'
    }
  ],
  invalid: [
    {
      code: '<script define:vars={{ theme }} data-theme="dark">apply(theme)</script>',
      filename: 'test.astro',
      errors: [{ messageId: 'unprocessedScript' }]
    },
    {
      code: `---
---
<script type="module">console.log('raw')</script>`,
      filename: 'test.astro',
      errors: [{ messageId: 'unprocessedScript' }]
    },
    {
      code: `---
---
<script src="../scripts/local.ts" defer></script>`,
      filename: 'test.astro',
      errors: [{ messageId: 'unprocessedScript' }]
    }
  ]
})
