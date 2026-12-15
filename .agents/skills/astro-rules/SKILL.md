# Astro Doctor — Rules Reference

> Astro Doctor scans `.astro` files for issues across performance, accessibility, security, and best practices.
> Inspired by [react-doctor](https://github.com/millionco/react-doctor) by Million Software, Inc.

## When to apply this skill

Load this skill when:
- You are about to write or modify a `.astro` component
- A PR review mentions an Astro Doctor finding
- You need to explain or fix an `astro-doctor/` ESLint warning or project audit

## Rules

### `astro-doctor/no-client-load-overuse` — performance, warning

The default limit is one `client:load` per file. Reserve immediate hydration for components that need it.

| Directive | When it hydrates | Use for |
|-----------|-----------------|---------|
| `client:load` | Immediately | Only critical above-the-fold interactive UI |
| `client:idle` | After browser is idle | Non-critical UI, footers, sidebars |
| `client:visible` | On viewport entry | Below-the-fold content, carousels |
| `client:media="(query)"` | When media query matches | Responsive-only components |

```astro
<!-- ❌ Both components hydrate immediately -->
<Search client:load />
<Counter client:load />

<!-- ✅ Hydrates after initial load — almost always better -->
<Counter client:idle />

<!-- ✅ Hydrates when scrolled into view -->
<NewsletterSignup client:visible />
```

### `astro-doctor/no-hydration-in-loop`

Review islands inside `map()` and `flatMap()` callbacks.

### `astro-doctor/no-fetch-waterfall`

Start independent frontmatter requests together when safe.

### `astro-doctor/no-collection-refetch`

Reuse content collection results and pass entries via route props.

### `astro-doctor/use-astro-image` — performance, warning

Use `<Image>` or `<Picture>` from `astro:assets` when an image needs optimization.
For an existing generator, verify its output first, then restrict the ESLint rule’s
`optimizedPaths` or `optimizedHelpers` options to its output directory or named import.
Dimensioned SVGs and responsive sources with width descriptors and sizes are recognized by default.

Benefits: automatic WebP/AVIF conversion, responsive `srcset`, build-time dimension extraction (prevents layout shift), enforced `alt`.

```astro
---
// ❌ No optimization, no srcset, no format conversion
---
<img src="/hero.jpg" alt="Hero" />

---
import { Image } from 'astro:assets'
import heroImage from '../assets/hero.jpg'
---
<!-- ✅ Optimized at build time -->
<Image src={heroImage} alt="Hero" />
```

### `astro-doctor/require-image-dimensions` — performance, warning

Public string image sources need dimensions. Remote string sources need dimensions or enabled `inferSize`; `inferSize={false}` does not enable inference. Aliased `Image` and `Picture` imports from `astro:assets` are recognized, and unrelated custom components are ignored. Astro can infer dimensions automatically for imported images from `src/`.

```astro
---
import { Image } from 'astro:assets'
---

<!-- ❌ May cause layout shift -->
<Image src="/hero.png" alt="Hero" />

<!-- ✅ Explicit dimensions for public image -->
<Image src="/hero.png" alt="Hero" width="1200" height="630" />

<!-- ✅ Remote dimensions inferred -->
<Image src="https://cdn.example.com/hero.png" alt="Hero" inferSize />
```

### `astro-doctor/no-conflicting-image-priority` — performance, warning

Check `<img>` and imported `Image` and `Picture` components for `loading="lazy"` with `fetchpriority="high"`. [Astro's priority prop](https://docs.astro.build/en/reference/modules/astro-assets/#priority) implies high fetch priority unless overridden. The rule skips unresolved values and offers no automatic fix.

For a critical hero image, remove `loading="lazy"` and keep `priority`. For a gallery far down the page, keep lazy loading and remove the high priority hint.

### `astro-doctor/no-missing-alt` — accessibility, error

All `<img>`, `<Image>`, and `<Picture>` elements must have `alt`.

- Descriptive images → meaningful text
- Decorative images → `alt=""` (empty string, not omitted) + `role="presentation"`

```astro
<!-- ❌ Missing alt — screen readers skip or announce URL -->
<img src="/logo.png" />

<!-- ✅ -->
<img src="/hero.jpg" alt="Mountain landscape at sunset" />
<img src="/divider.svg" alt="" role="presentation" />
```

### `astro-doctor/no-set-html` — security, warning

`set:html` injects raw HTML — XSS risk when the value comes from user input.

```astro
---
const userContent = await getUserPost()
---

<!-- ❌ XSS risk -->
<div set:html={userContent} />

<!-- ✅ Escape: Astro escapes JSX expressions by default -->
<div>{userContent}</div>

<!-- ✅ If you must inject HTML, sanitize first -->
import DOMPurify from 'isomorphic-dompurify'
<div set:html={DOMPurify.sanitize(userContent)} />
```

### `astro-doctor/no-public-secret-env` — security, warning

Checks dot access, static bracket access, and destructuring of `import.meta.env`. Secret keywords must be underscore-separated name segments, so `PUBLIC_KEYBOARD_LAYOUT` is allowed. The exact name `PUBLIC_TURNSTILE_SITE_KEY` identifies the public widget key. The CLI uses the same check for `.env.example`.

`PUBLIC_` variables are exposed to client-side code. Do not put secret-looking names behind the public prefix.

```astro
---
// ❌ Exposed to browser code
const token = import.meta.env.PUBLIC_API_KEY
---

---
// ✅ Keep secrets server-only
const token = import.meta.env.API_KEY
const apiUrl = import.meta.env.PUBLIC_API_URL
---
```

### `astro-doctor/no-non-serializable-island-props`

Pass data to hydrated islands and define callbacks on the client.

### `astro-doctor/no-prerender-mismatch`

Avoid exporting `getStaticPaths()` together with `prerender = false`.

### `astro-doctor/no-browser-globals-in-frontmatter`

Move unguarded browser APIs from frontmatter to client scripts.

### `astro-doctor/no-duplicate-navigation-listeners`

Use a persistent guard before listener registration or pass an abort signal and clean up before the next swap. A callback-local flag resets on every navigation.

### `astro-doctor/no-astro-component-hydration` — best-practices, warning

Use `client:*` directives on interactive framework components. An imported `.astro` component renders HTML without a client runtime.

```astro
---
import Card from '../components/Card.astro'
import Counter from '../components/Counter.tsx'
---

<!-- ❌ The directive targets the Astro wrapper -->
<Card client:visible><Counter /></Card>

<!-- ✅ Hydrate the interactive counter -->
<Card><Counter client:visible /></Card>
```

### `astro-doctor/prefer-class-list` — best-practices, warning

Use `class:list` for conditional classes. Keep interpolation for dynamic fragments of one token.

```astro
---
const isActive = true
const variant = 'primary'
---

<!-- ❌ Template literal — trailing space bugs, hard to extend -->
<button class={`btn btn-${variant} ${isActive ? 'active' : ''}`}>Click</button>

<!-- ✅ class:list — idiomatic Astro, supports objects and arrays -->
<button class:list={['btn', `btn-${variant}`, { active: isActive }]}>Click</button>
```

### `astro-doctor/no-blocking-script` — performance, warning

For a local script in `src/`, keep only its relative `src` attribute so Astro can bundle it as a module. For scripts in `public/` or on a CDN, use `is:inline` and select the appropriate loading strategy. If a later inline script depends on a library, arrange for both to run in order before deferring the library.

| Strategy | Behavior | Best for |
|----------|----------|----------|
| `defer` | Downloads async, executes in order after parse | Scripts that depend on each other |
| `async` | Downloads async, executes immediately on load | Independent scripts (analytics) |
| `type="module"` | Deferred by default, supports ESM imports | External modules |

```astro
<!-- ❌ Blocks HTML parsing until downloaded + executed -->
<script is:inline src="/analytics.js"></script>

<!-- ✅ Deferred — preserves execution order -->
<script is:inline src="/analytics.js" defer></script>

<!-- ✅ Async — fires as soon as downloaded -->
<script is:inline src="https://cdn.example.com/widget.js" async></script>

<!-- ✅ Astro bundles the local module -->
<script src="../scripts/menu.ts"></script>
```

### `astro-doctor/no-unprocessed-script-surprises` — performance, warning

Astro processes scripts with no attributes other than `src`. Other attributes and `is:inline` intentionally skip bundling, TypeScript processing, and deduplication.

```astro
<!-- ❌ Opts out of Astro processing -->
<script type="module">
  console.log('raw')
</script>

<!-- ✅ Processed by Astro -->
<script>
  console.log('bundled')
</script>
```

### `astro-doctor/no-missing-lang` — accessibility, error

All `<html>` elements must have a `lang` attribute. Screen readers and search engines use it to determine page language. Missing `lang` is a WCAG 2.1 Level A failure (SC 3.1.1).

```astro
<!-- ❌ Missing lang — screen readers may mispronounce content -->
<html>
  <head><title>My Site</title></head>
  <body>...</body>
</html>

<!-- ✅ Explicit lang -->
<html lang="en">
  <head><title>My Site</title></head>
  <body>...</body>
</html>

<!-- ✅ Dynamic lang (i18n) -->
<html lang={Astro.currentLocale ?? 'en'}>
  ...
</html>
```

### `astro-doctor/require-island-fallback` — accessibility, warning

`client:only` and `server:defer` islands should include fallback content so users have useful initial UI while the island loads.

```astro
---
import Chart from '../components/Chart.tsx'
---

<!-- ❌ Empty until hydrated -->
<Chart client:only="react" />

<!-- ✅ Fallback is visible immediately -->
<Chart client:only="react">
  <div slot="fallback">Loading chart...</div>
</Chart>
```

### `astro-doctor/no-process-env` — best-practices, warning

`process.env` is Node.js-only and doesn't work in client code or respect Astro's `PUBLIC_` prefix rules. Use `import.meta.env` everywhere.

```astro
---
// ❌ Doesn't work in client context, no PUBLIC_ support
const apiKey = process.env.API_KEY
const siteUrl = process.env.PUBLIC_SITE_URL
---

---
// ✅ Works server and client, respects PUBLIC_ visibility
const apiKey = import.meta.env.API_KEY
const siteUrl = import.meta.env.PUBLIC_SITE_URL
---
```

### `astro-doctor/prefer-content-collections` — best-practices, warning

Migrate legacy `Astro.glob()` calls. Consider `getCollection()` for typed frontmatter and validation. Direct `import.meta.glob()` imports remain useful for raw Markdown and compiled module helpers.

```astro
---
// ❌ No types, no build-time validation, no caching
const posts = await Astro.glob('../content/blog/*.md')
---
<ul>{posts.map(p => <li>{p.frontmatter.title}</li>)}</ul>

---
// ❌ Also untyped for structured content
const posts = import.meta.glob('../content/blog/*.md')
---

---
// ✅ Typed via schema, validated at build, cached
import { getCollection } from 'astro:content'
const posts = await getCollection('blog', ({ data }) => !data.draft)
---
<ul>{posts.map(p => <li>{p.data.title}</li>)}</ul>
```

Note: `import.meta.glob()` for non-content assets (images, JSON, etc.) is fine and not flagged.

## Integration audits

### `astro-doctor/require-sitemap-site` — best-practices, warning

When `@astrojs/sitemap` is active, set [`site`](https://docs.astro.build/en/guides/integrations-guide/sitemap/#usage) to the deployed HTTP or HTTPS URL. The audit skips values it cannot resolve statically.

```diff
 import sitemap from '@astrojs/sitemap'
 import { defineConfig } from 'astro/config'

 export default defineConfig({
+  site: 'https://example.com',
   integrations: [sitemap()],
 })
```

### `astro-doctor/require-server-adapter` — best-practices, strict and all

Check for an [adapter](https://docs.astro.build/en/guides/on-demand-rendering/#server-adapters) when you use `output: 'server'`, a `server:defer` island, or `export const prerender = false` in a page or endpoint. Confirm whether the host already supplies an adapter. For a standalone Node.js deployment, install `@astrojs/node` and configure it in `astro.config.*`.

```diff
+import node from '@astrojs/node'
 import { defineConfig } from 'astro/config'

 export default defineConfig({
   output: 'server',
+  adapter: node({ mode: 'standalone' }),
 })
```

## Astro 7 project audits

### `astro-doctor/no-legacy-astro-7-markdown` — best-practices, warning

Astro 7 changed the default Markdown processor. If `markdown.remarkPlugins`, `markdown.rehypePlugins`, or `markdown.remarkRehype` are nonempty, install `@astrojs/markdown-remark` and move those options to the processor.

```diff
+import { unified } from '@astrojs/markdown-remark'
 import { defineConfig } from 'astro/config'
 import remarkToc from 'remark-toc'

 export default defineConfig({
-  markdown: { remarkPlugins: [remarkToc] },
+  markdown: { processor: unified({ remarkPlugins: [remarkToc] }) },
 })
```

### `astro-doctor/no-removed-astro-db` — best-practices, warning

Astro 7 removed `@astrojs/db`. Migrate the data and queries to a supported database client, remove the integration from `astro.config.*`, then remove the package from `dependencies` or `devDependencies`.

```diff
   "dependencies": {
-    "@astrojs/db": "^0.18.0",
     "astro": "^7.0.0"
   }
```

## Configuration

Create `doctor.config.ts` in your project root to override severities:

```ts
import type { AstroDoctorConfig } from '@santi020k/astro-doctor'

export default {
  preset: 'recommended',
  rules: {
    'astro-doctor/no-client-load-overuse': 'error',  // promote to error
    'astro-doctor/no-set-html': 'off',                // disable if you sanitize globally
  },
} satisfies AstroDoctorConfig
```

Also supports: `doctor.config.js`, `.mjs`, `.cjs`, `.json`, `.jsonc`

## Running

```bash
pnpm dlx @santi020k/astro-doctor@latest            # scan current directory
pnpm dlx @santi020k/astro-doctor@latest --dir apps/site  # scan the app root
pnpm dlx @santi020k/astro-doctor@latest --json     # JSON output to stdout
pnpm dlx @santi020k/astro-doctor@latest install    # install agent skills
```
