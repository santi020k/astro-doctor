import * as astroParser from 'astro-eslint-parser'
import { RuleTester } from 'eslint'
import { describe, test } from 'vitest'

import rule from '../../src/rules/no-blocking-script.js'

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

ruleTester.run('no-blocking-script', rule, {
  valid: [
    ...[
      'defer={true}',
      'async={true}',
      'async={false} defer',
      'defer={false} async',
      'defer="false"',
      'defer={loadLater}'
    ].map(attributes => ({
      code: `<script src="/widget.js" ${attributes}></script>`,
      filename: 'test.astro'
    })),
    {
      code: '<script type="application/json" src="/data.json"></script>',
      filename: 'test.astro'
    },
    {
      code: '<script src="../scripts/local.ts"></script><script src="./counter.js"></script>',
      filename: 'test.astro'
    },
    // Inline script body — no src, doesn't block parser
    {
      code: "---\n---\n<script>console.log('hello')</script>",
      filename: 'test.astro'
    },
    // External script with defer
    {
      code: '---\n---\n<script src="/analytics.js" defer></script>',
      filename: 'test.astro'
    },
    // External script with async
    {
      code: '---\n---\n<script src="/widget.js" async></script>',
      filename: 'test.astro'
    },
    // External script with type="module" (always deferred by the browser)
    {
      code: '---\n---\n<script src="/app.js" type="module"></script>',
      filename: 'test.astro'
    },
    // Astro-processed script (no is:inline, no src) — bundled and deferred
    {
      code: "---\nimport { something } from './lib'\n---\n<script>something()</script>",
      filename: 'test.astro'
    },
    // Non-astro files are ignored
    {
      code: '<script src="/app.js"></script>',
      filename: 'test.html'
    }
  ],
  invalid: [
    ...[
      '<script defer src="/init.js"></script>',
      '<script defer={true} src="/init.js"></script>',
      '<script type="module" src="/init.js"></script>',
      '<script type="module">initialize()</script>',
      '<script src="./init.js"></script>',
      '<script>initialize()</script>'
    ].map(initializer => ({
      code: `${initializer}<script is:inline src="/lib.js"></script>`,
      filename: 'test.astro',
      errors: [{ messageId: 'blockingScript', suggestions: 0 }]
    })),
    ...['defer={false}', 'async={false}', 'defer={null}', 'defer={false} async={false}'].map(attributes => ({
      code: `<script src="/widget.js" ${attributes}></script>`,
      filename: 'test.astro',
      errors: [{ messageId: 'blockingScript', suggestions: 0 }]
    })),
    {
      code: '<script async src="/init.js"></script><script src="/lib.js"></script>',
      filename: 'test.astro',
      errors: [{ messageId: 'blockingScript', suggestions: 1 }]
    },
    {
      code: [
        '<head><script is:inline src="/animation.js"></script><script is:inline src="/ease.js"></script></head>',
        '<body><script is:inline set:html={timeline}></script></body>'
      ].join('\n'),
      filename: 'test.astro',
      errors: [
        { messageId: 'blockingScript', suggestions: 0 },
        { messageId: 'blockingScript', suggestions: 0 }
      ]
    },
    {
      code: '<script src="/global.js"></script><script is:inline>global.run()</script>',
      filename: 'test.astro',
      errors: [{ messageId: 'blockingScript', suggestions: 0 }]
    },
    {
      code: '<script src="/global.js"></script><script define:vars={{ theme }}>global.run(theme)</script>',
      filename: 'test.astro',
      errors: [{ messageId: 'blockingScript', suggestions: 0 }]
    },
    {
      code: [
        '<script is:inline>init()</script>',
        '<script src="/widget.js"></script>',
        '<script type="application/ld+json" set:html={json}></script>',
        '<script type="module">run()</script>',
        '<script src="./bundled.ts"></script>',
        '<script src="/lazy.js" defer></script>',
        '<script>bundled()</script>'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'blockingScript', suggestions: 1 }]
    },
    {
      code: '<script is:inline src="./counter.js"></script><script src="../scripts/local.js" data-id="counter"></script>',
      filename: 'test.astro',
      errors: [
        { messageId: 'blockingScript', suggestions: 0 },
        { messageId: 'blockingScript', suggestions: 1 }
      ]
    },
    // External script without any loading strategy — render-blocking
    {
      code: '---\n---\n<script src="https://cdn.example.com/widget.js"></script>',
      filename: 'test.astro',
      errors: [
        {
          messageId: 'blockingScript',
          suggestions: [
            {
              messageId: 'addDefer',
              output: '---\n---\n<script defer src="https://cdn.example.com/widget.js"></script>'
            }
          ]
        }
      ]
    },
    // is:inline + src without defer/async
    {
      code: '---\n---\n<script is:inline src="/legacy.js"></script>',
      filename: 'test.astro',
      errors: [{ messageId: 'blockingScript', suggestions: 1 }]
    },
    // Multiple blocking scripts — one error each
    {
      code: ['---', '---', '<script src="/analytics.js"></script>', '<script src="/widget.js"></script>'].join('\n'),
      filename: 'test.astro',
      errors: [
        { messageId: 'blockingScript', suggestions: 0 },
        { messageId: 'blockingScript', suggestions: 1 }
      ]
    }
  ]
})
