import rule from '../../src/rules/no-duplicate-navigation-listeners.js'
import { ruleTester } from '../utils/frontmatter.js'

const filename = 'test.astro'
const script = (body: string): string => `<script>
  document.addEventListener('astro:page-load', () => {
    ${body}
  })
</script>`
const setup = (body: string): string => `<script>
  let bound = false
  const initialize = () => {
    ${body}
  }
  document.addEventListener('astro:page-load', initialize)
</script>`

ruleTester.run('no-duplicate-navigation-listeners', rule, {
  valid: [
    ...[
      ['true', '{ capture: true }'],
      ['true', '{ capture: true, once: true }'],
      ['{ capture: true as const }', 'true'],
      ['{ passive: true, capture: true }', 'true'],
      ['{ passive: true }', 'false'],
      ['false', '{ capture: false }'],
      ['options', 'true']
    ].map(([add, remove]) => ({
      code: script(`const onClick = () => {}
    const options = { capture: true }
    window.addEventListener('click', onClick, ${add})
    window.removeEventListener('click', onClick, ${remove})`),
      filename
    })),
    {
      code: script(`const onClick = () => {}
    document.addEventListener('astro:before-swap', () => window.removeEventListener('click', onClick, true), { once: true })
    window.addEventListener('click', onClick, true)`),
      filename
    },
    {
      code: "<script data-astro-rerun>if (!window.ready) window.addEventListener('resize', () => {})</script>",
      filename
    },
    {
      code: "<script data-astro-rerun>document.addEventListener('astro:page-load', initialize, { once: true })</script>",
      filename
    },
    { code: "<script data-astro-rerun>window.addEventListener('resize', window.onResize)</script>", filename },
    { code: "<script>document.addEventListener('astro:page-load', () => {})</script>", filename },
    { code: script("document.querySelector('button')?.addEventListener('click', () => {})"), filename },
    { code: script("window.addEventListener('click', stableCallback)"), filename },
    { code: script("window.addEventListener('click', () => {}, { signal: controller.signal })"), filename },
    {
      code: script(`const controller = new AbortController()
    const options = { signal: controller.signal }
    const onResize = () => {}
    button.addEventListener('click', onResize, options)
    window.addEventListener('resize', onResize, options)
    document.addEventListener('astro:before-swap', () => controller.abort(), { once: true })`),
      filename
    },
    {
      code: script(`const options: AddEventListenerOptions = { once: true }
    document.addEventListener('click', () => {}, options)`),
      filename
    },
    {
      code: script(`{
      const options = { ...defaults, signal } satisfies AddEventListenerOptions
      window.addEventListener('resize', () => {}, options)
    }
    {
      const options = { once: true }
      document.addEventListener('click', () => {}, options)
    }`),
      filename
    },
    {
      code: `<script>
        const options = { once: true } as const
        document.addEventListener('astro:page-load', () => {
          window.addEventListener('resize', () => {})
        }, options)
      </script>`,
      filename
    },
    {
      code: setup(`if (!bound) {
      bound = true
      document.addEventListener('click', () => {})
      document.addEventListener('keydown', () => {})
    }`),
      filename
    },
    {
      code: setup(`if (bound) return
    bound = true
    document.addEventListener('keydown', () => {})`),
      filename
    },
    {
      code: setup(`if (bound) { return }
    bound = true
    window.addEventListener('resize', () => {})`),
      filename
    },
    { code: script("document.addEventListener('astro:before-swap', () => {}, { once: true })"), filename },
    { code: script("// window.addEventListener('resize', () => {})"), filename },
    { code: script('const label = "window.addEventListener(\'resize\', () => {})"'), filename },
    { code: "<script>window.addEventListener('resize', () => {})</script>", filename },
    {
      code: `<script>
        document.addEventListener('astro:page-load', () => {
          window.addEventListener('resize', () => {})
        }, { once: true })
      </script>`,
      filename
    },
    {
      code: script(`const onResize = () => {}
    window.addEventListener('resize', onResize)
    document.addEventListener('astro:before-swap', () => window.removeEventListener('resize', onResize), { once: true })`),
      filename
    },
    { code: script("document.addEventListener('click', () => {})"), filename: 'test.html' },
    {
      code: script("document.addEventListener('click', () => {})").replace('<script>', '<script type="text/plain">'),
      filename
    }
  ],
  invalid: [
    ...[
      "window.removeEventListener('click', onClick); window.addEventListener('click', onClick)",
      "window.addEventListener('click', onClick); const unused = () => window.removeEventListener('click', onClick)",
      "window.addEventListener('click', onClick); document.addEventListener('astro:before-swap', onClick => window.removeEventListener('click', onClick), { once: true })",
      "window.addEventListener('click', onClick); { const onClick = () => {}; window.removeEventListener('click', onClick) }",
      "window.addEventListener('click', onClick, true); window.removeEventListener('click', onClick)",
      "window.addEventListener('click', onClick); window.removeEventListener('click', onClick, { capture: true })",
      "window.addEventListener('click', onClick, { capture: true }); window.removeEventListener('click', onClick, false)",
      "window.addEventListener('click', onClick, options); window.removeEventListener('click', onClick, { passive: true })",
      "window.addEventListener('click', onClick, { capture: dynamic }); window.removeEventListener('click', onClick)",
      "window.addEventListener('click', onClick, { capture: true, ...rest }); window.removeEventListener('click', onClick)",
      "window.addEventListener('click', onClick, true); document.addEventListener('astro:before-swap', () => window.removeEventListener('click', onClick), { once: true })"
    ].map(registration => ({
      code: script(`const onClick = () => {}
    const options = { capture: true }
    ${registration}`),
      filename,
      errors: [{ messageId: 'duplicateListener' }]
    })),
    {
      code: "<script data-astro-rerun>document.addEventListener('astro:page-load', () => {})</script>",
      filename,
      errors: [{ messageId: 'duplicateListener' }]
    },
    {
      code: "<script data-astro-rerun>window.addEventListener('resize', () => {})</script>",
      filename,
      errors: [{ messageId: 'duplicateListener' }]
    },
    {
      code: script("window.addEventListener('resize', () => {})"),
      filename,
      errors: [{ messageId: 'duplicateListener', line: 3, column: 5 }]
    },
    {
      code: script("document.addEventListener('keydown', (event: KeyboardEvent) => log(event), { capture: true })"),
      filename,
      errors: [{ messageId: 'duplicateListener' }]
    },
    ...[
      'let options = { once: true }; options = { once: false }',
      'const options = { once: true }; options.once = false',
      'const options = { signal }; delete options.signal',
      'const options = { signal }; configure(options)',
      'function reset() { options.once = false } const options = { once: true }; reset()',
      'const options = { once: true, ...overrides }',
      'const options = { once: false }',
      'const options = { signal: undefined }',
      '{ const options = { once: true } }'
    ].map(declaration => ({
      code: script(`${declaration}
    window.addEventListener('resize', () => {}, options)`),
      filename,
      errors: [{ messageId: 'duplicateListener' }]
    })),
    {
      code: `<script>
        const options = { once: true }
        document.addEventListener('astro:page-load', options => {
          window.addEventListener('resize', () => {}, options)
        })
      </script>`,
      filename,
      errors: [{ messageId: 'duplicateListener' }]
    },
    {
      code: script(`let bound = false
    if (bound) return
    bound = true
    document.addEventListener('click', () => {})`),
      filename,
      errors: [{ messageId: 'duplicateListener' }]
    },
    {
      code: `<script>
        const reset = () => { bound = false }
        let bound = false
        document.addEventListener('astro:page-load', () => {
          reset()
          if (!bound) {
            bound = true
            document.addEventListener('click', () => {})
          }
        })
      </script>`,
      filename,
      errors: [{ messageId: 'duplicateListener' }]
    },
    ...[
      'let bound = false; if (bound) return; bound = true',
      'bound = false; if (bound) return; bound = true',
      'if (bound) return; bound = true; schedule(() => { bound = false })',
      'if (bound) return',
      'if (bound) log(); bound = true',
      'if (!bound) { bound = true }'
    ].map(guard => ({
      code: setup(`${guard}
    document.addEventListener('click', () => {})`),
      filename,
      errors: [{ messageId: 'duplicateListener' }]
    })),
    {
      code: setup(`if (!bound) {
      bound = true
      document.addEventListener('click', () => {})
    }
    window.addEventListener('resize', () => {})`),
      filename,
      errors: [{ messageId: 'duplicateListener', line: 8 }]
    },
    {
      code: setup(`if (bound) return
    bound = true
    window.addEventListener('resize', () => {})`).replace('<script>', '<script data-astro-rerun>'),
      filename,
      errors: [
        { messageId: 'duplicateListener', line: 6 },
        { messageId: 'duplicateListener', line: 8 }
      ]
    },
    {
      code: `<script is:inline>
        document.addEventListener('astro:after-swap', function () {
          document.addEventListener('click', function () {})
        })
      </script>`,
      filename,
      errors: [{ messageId: 'duplicateListener', line: 3 }]
    },
    {
      code: script("const onResize = () => {}\nwindow.addEventListener('resize', onResize)"),
      filename,
      errors: [{ messageId: 'duplicateListener', line: 4 }]
    },
    {
      code: `<script>
        function setup() { window.addEventListener('resize', () => {}) }
        document.addEventListener('astro:page-load', setup)
      </script>`,
      filename,
      errors: [{ messageId: 'duplicateListener', line: 2 }]
    }
  ]
})
