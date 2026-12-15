# Astro Doctor

Your agent writes bad Astro. This catches it.

> Inspired by [react-doctor](https://github.com/millionco/react-doctor) by Million Software, Inc — the same concept, built for Astro.

## What This Skill Does

Astro Doctor scans your codebase and reports issues across four categories with 22 Astro Doctor template rules, 15 project audits, and up to 54 official Astro ESLint rules.

- **Performance** — client directive overuse, unoptimized images, missing image dimensions, conflicting image priority, render-blocking scripts, unprocessed script opt-outs
- **Accessibility** — missing alt text, missing HTML lang attribute, missing island fallback content
- **Security** — unsafe `set:html` usage, public env vars that look like secrets
- **Best Practices** — component hydration, dynamic class patterns, environment variable access, content management, sitemap and adapter configuration, Astro 7 migrations

## Inspect the rules

Use `astro-doctor env --json` after installing dependencies to check the local Node.js version, Astro version, and integration peer ranges.
Use `astro-doctor rules list --preset recommended --json` to find enabled checks. Filter the list with `--category performance` or another category.
Run `astro-doctor rules explain <rule-id> --json` for details and `astro-doctor explain-config <file> --json` for project overrides.

## Optional analyses

- Use `astro-doctor repos --dir .. --json` to inspect sibling Git projects when requested. Add `--scan` for recommended app checks or `--scan --include-libraries` to include component templates without app audits or build requirements. Check `scan.scope` for `project` or `templates`. Review source findings even when the app reports `invalid-site`. Each `configuredOff` location still counts. Run the regular app scan to apply configuration.
- Run `astro-doctor audit --json` on assembled HTML for combined links, SEO and island data. All build commands detect static settings. Override computed values with `--base`, `--site` and `--out-dir`. Repeat `--exclude` for intentionally omitted routes.
- Use `astro-doctor links --json` for every affected location, including duplicate IDs and redirects from `_redirects`. Verify suggested `--base` values before rerunning. Keep external checks off unless the user requests them. They send URLs including query strings.
- Use `astro-doctor seo --require-sitemap-coverage --require-json-ld` for canonical consistency across local sitemaps and structured data. Only allow intentional remote origins with repeated `--sitemap-origin`. Their entries remain unverified.
- After building, use `astro-doctor islands --json` to inspect client directives and local JavaScript per page. Apply `--max-eager` and `--max-js-kb` only for agreed budgets.
- Use `astro-doctor runtime <url> --json` to measure a running page in Chromium. Traces are optional and may contain private page data.
- Use `astro-doctor dead-code --json` for unreachable file candidates. Verify dynamic references and consumers before removing anything.
- Use `astro-doctor duplicates --json` to locate matching sections of at least four template elements.

## Rules

### Performance

#### `no-client-load-overuse`

**Severity: warning**

The rule allows one `client:load` per file by default. Reserve it for a component that needs immediate interaction.

Prefer:

- `client:idle` — hydrates after the browser is idle (non-critical UI, footers, sidebars)
- `client:visible` — hydrates when the component enters the viewport (below-the-fold content, carousels)
- `client:media="(query)"` — hydrates only when a media query matches (responsive components)

```astro
<!-- ❌ Both components hydrate immediately -->
<Search client:load />
<Counter client:load />

<!-- ✅ Hydrates after initial load -->
<Counter client:idle />

<!-- ✅ Hydrates on viewport entry -->
<NewsletterSignup client:visible />
```

#### `no-hydration-in-loop`

Review islands inside `map()` and `flatMap()` callbacks.

#### `no-fetch-waterfall`

Start independent frontmatter requests together when safe.

#### `no-collection-refetch`

Reuse content collection results and pass entries via route props.

#### `use-astro-image`

**Severity: warning**

Template rules follow markup in conditional expressions and mapped callbacks. This check
accepts SVGs with provably positive dimensions and responsive images with static `sizes` and a
width-based `srcset` or generated `srcSet.attribute`. Always check alt text separately.
For prepared images, scope exceptions in Doctor or ESLint configs to verified `optimizedPaths` or named
`optimizedHelpers` imports. Both lists are empty by default.

Raw `<img>` elements bypass Astro's built-in image optimization pipeline. Use `<Image>` or `<Picture>` from `astro:assets` to get:

- Automatic format conversion (WebP / AVIF)
- Responsive `srcset` generation
- Build-time dimension extraction (prevents layout shift)
- Enforced `alt` attribute

```astro
---
// ❌ Raw img — no optimization
---
<img src="/hero.jpg" alt="Hero" />

---
// ✅ Astro Image — optimized at build time
import { Image } from 'astro:assets'
import heroImage from '../assets/hero.jpg'
---
<Image src={heroImage} alt="Hero" />
```

#### `no-blocking-script`

**Severity: warning**

Astro bundles local scripts in `src/` as modules when `src` is the only attribute. Adding `defer` to those scripts disables bundling. Check for later inline code that depends on a classic script before changing execution order. Move dependent code together or wait for the script to load.

```astro
<!-- ❌ Blocks HTML parsing until downloaded + executed -->
<script is:inline src="/analytics.js"></script>

<!-- ✅ defer — preserves execution order, non-blocking -->
<script is:inline src="/analytics.js" defer></script>

<!-- ✅ async — fires as soon as downloaded -->
<script is:inline src="https://cdn.example.com/widget.js" async></script>

<!-- ✅ Astro bundles the local module -->
<script src="../scripts/menu.ts"></script>
```

#### `no-unprocessed-script-surprises`

**Severity: warning**

Astro processes scripts with no attributes other than `src`. Adding attributes such as `type`, `defer`, `async`, `data-*`, or `is:inline` opts out of bundling, TypeScript processing, and deduplication. The `define:vars` directive implies inline execution and does not trigger a warning on its own.

```astro
<!-- ❌ Opts out of Astro processing -->
<script type="module">
  console.log('raw browser script')
</script>

<!-- ✅ Processed by Astro -->
<script>
  console.log('bundled and deduped')
</script>
```

#### `require-image-dimensions`

**Severity: warning**

Astro can infer dimensions for imported images from `src/`, but public and remote image strings need dimensions or `inferSize` to avoid layout shift.

```astro
---
import { Image } from 'astro:assets'
---

<!-- ❌ public image without dimensions -->
<Image src="/hero.png" alt="Hero" />

<!-- ✅ public image with dimensions -->
<Image src="/hero.png" alt="Hero" width="1200" height="630" />

<!-- ✅ remote image with inferred dimensions -->
<Image src="https://cdn.example.com/hero.png" alt="Hero" inferSize />
```

#### `no-conflicting-image-priority`

**Severity: warning**

Pairing `loading="lazy"` with `fetchpriority="high"` can delay an important image. The rule checks `<img>` and imported `Image` and `Picture` components, including aliases. [Astro's priority prop](https://docs.astro.build/en/reference/modules/astro-assets/#priority) supplies high fetch priority by default. The rule skips uncertain values and leaves the choice of fix to you.

Keep `priority` alone for a critical hero image. For an image below the fold, keep lazy loading and remove the high priority hint.

```astro
---
import { Image, Picture } from 'astro:assets'
import hero from '../assets/hero.jpg'
import map from '../assets/map.jpg'
---
<Image src={hero} alt="Snowy peaks" priority />
<Picture src={map} alt="Trail map" loading="lazy" />
```

### Accessibility

#### `no-missing-alt`

**Severity: error**

All `<img>`, `<Image>`, and `<Picture>` elements must have an `alt` attribute.

- Descriptive images: use a meaningful description
- Decorative images: use `alt=""` with `role="presentation"`

```astro
<!-- ❌ Missing alt -->
<img src="/logo.png" />

<!-- ✅ Descriptive alt -->
<img src="/hero.jpg" alt="Mountain landscape at sunset" />

<!-- ✅ Decorative image -->
<img src="/divider.svg" alt="" role="presentation" />
```

#### `no-missing-lang`

**Severity: error**

The `<html>` element must have a `lang` attribute. Screen readers and search engines use it to determine page language. Missing `lang` is a WCAG 2.1 Level A failure (SC 3.1.1).

```astro
<!-- ❌ Missing lang — WCAG SC 3.1.1 failure -->
<html>
  <head><title>My Site</title></head>
  <body>...</body>
</html>

<!-- ✅ Always set lang -->
<html lang="en">
  ...
</html>
```

#### `require-island-fallback`

**Severity: warning**

`client:only` skips server rendering and `server:defer` renders later on demand. Provide fallback content so users do not see an empty region while the island loads.

```astro
---
import Chart from '../components/Chart.tsx'
---

<!-- ❌ Empty until the client component loads -->
<Chart client:only="react" />

<!-- ✅ Useful initial UI -->
<Chart client:only="react">
  <div slot="fallback">Loading chart...</div>
</Chart>
```

### Security

#### `no-set-html`

**Severity: warning**

`set:html` injects raw HTML into the DOM and is a potential XSS vector when the value comes from user input or external sources.

```astro
---
const userContent = await getUserPost() // ⚠️ untrusted
---

<!-- ❌ XSS risk if userContent contains <script> tags -->
<div set:html={userContent} />

<!-- ✅ Escaped output -->
<div>{userContent}</div>

<!-- ✅ If you must use set:html, sanitize first -->
import DOMPurify from 'isomorphic-dompurify'
<div set:html={DOMPurify.sanitize(userContent)} />
```

#### `no-public-secret-env`

**Severity: warning**

Variables prefixed with `PUBLIC_` are exposed to browser code. Names like `PUBLIC_TOKEN`, `PUBLIC_SECRET`, `PUBLIC_PASSWORD`, and `PUBLIC_API_KEY` usually indicate accidental secret exposure. The exact name `PUBLIC_TURNSTILE_SITE_KEY` identifies the public widget key. The secret validation key belongs on the server.

```astro
---
// ❌ Exposed to the client bundle
const apiKey = import.meta.env.PUBLIC_API_KEY
---

---
// ✅ Server-only secret, public non-secret URL
const apiKey = import.meta.env.API_KEY
const apiUrl = import.meta.env.PUBLIC_API_URL
---
```

### Best Practices

#### `no-non-serializable-island-props`

Pass data to hydrated islands and define callbacks on the client.

#### `no-prerender-mismatch`

Avoid exporting `getStaticPaths()` together with `prerender = false`.

#### `no-browser-globals-in-frontmatter`

Move unguarded browser APIs from frontmatter to client scripts.

#### `no-duplicate-navigation-listeners`

Avoid accumulating window and document listeners during Astro navigation. Prefer cleanup with an abort signal or a persistent guard set before registration.

#### `no-astro-component-hydration`

**Severity: warning**

An imported `.astro` component renders HTML without a client runtime. Move the `client:*` directive to the interactive framework component or add a `<script>` inside the Astro component.

```astro
---
import Card from '../components/Card.astro'
import Counter from '../components/Counter.tsx'
---

<!-- ❌ The Astro wrapper cannot hydrate -->
<Card client:visible><Counter /></Card>

<!-- ✅ Hydrate only the counter -->
<Card><Counter client:visible /></Card>
```

#### `prefer-class-list`

**Severity: warning**

Use `class:list` to assemble whole conditional classes. Keep interpolation for a prefix or suffix within one token. `class:list` supports arrays, objects (for conditionals), and nested lists.

```astro
---
const isActive = true
const variant = 'primary'
---

<!-- ❌ Template literal — hard to read, easy to get wrong -->
<button class={`btn btn-${variant} ${isActive ? 'active' : ''}`}>Click</button>

<!-- ✅ class:list — idiomatic Astro -->
<button class:list={['btn', `btn-${variant}`, { active: isActive }]}>Click</button>
```

#### `no-process-env`

**Severity: warning**

`process.env` is Node.js-only and doesn't work in client-side code or respect Astro's `PUBLIC_` prefix visibility rules. Use `import.meta.env` instead.

```astro
---
// ❌ Node.js-only — breaks in client context, no PUBLIC_ support
const apiKey = process.env.API_KEY
---

---
// ✅ Works server and client, respects PUBLIC_ visibility
const apiKey = import.meta.env.API_KEY
const siteUrl = import.meta.env.PUBLIC_SITE_URL
---
```

#### `prefer-content-collections`

**Severity: warning**

Migrate legacy `Astro.glob()` calls. For Markdown matched by `import.meta.glob()`, consider collections if the app needs structured content. Content Collections provide TypeScript types, build-time validation, and caching.

```astro
---
// ❌ No types, no validation, no caching
const posts = await Astro.glob('../content/blog/*.md')
---

---
// ❌ Also untyped for structured content
const posts = import.meta.glob('../content/blog/*.md')
---

---
// ✅ Typed, validated at build time, cached
import { getCollection } from 'astro:content'
const posts = await getCollection('blog', ({ data }) => !data.draft)
---
```

### Integration audits

#### `require-sitemap-site`

**Recommended warning**

When `@astrojs/sitemap` is active, set [`site`](https://docs.astro.build/en/guides/integrations-guide/sitemap/#usage) to the deployed HTTP or HTTPS URL. The audit skips values it cannot resolve statically.

```diff
 import sitemap from '@astrojs/sitemap'
 import { defineConfig } from 'astro/config'

 export default defineConfig({
+  site: 'https://example.com',
   integrations: [sitemap()],
 })
```

#### `require-server-adapter`

**Enabled as an error in strict and all**

Check for an [adapter](https://docs.astro.build/en/guides/on-demand-rendering/#server-adapters) when you use `output: 'server'`, a `server:defer` island, or `export const prerender = false` in a page or endpoint. Confirm whether the host already supplies an adapter. For a standalone Node.js deployment, install `@astrojs/node` and configure it in `astro.config.*`.

```diff
+import node from '@astrojs/node'
 import { defineConfig } from 'astro/config'

 export default defineConfig({
   output: 'server',
+  adapter: node({ mode: 'standalone' }),
 })
```

### Astro 7 project audits

#### `no-legacy-astro-7-markdown`

**Severity: warning**

Astro 7 changed the default Markdown processor. To keep using `remarkPlugins`, `rehypePlugins`, or `remarkRehype`, run `pnpm add @astrojs/markdown-remark` and move those options into `unified()`.

```diff
+import { unified } from '@astrojs/markdown-remark'
 import { defineConfig } from 'astro/config'
 import remarkToc from 'remark-toc'

 export default defineConfig({
-  markdown: { remarkPlugins: [remarkToc] },
+  markdown: { processor: unified({ remarkPlugins: [remarkToc] }) },
 })
```

#### `no-removed-astro-db`

**Severity: warning**

Astro 7 removed `@astrojs/db`. Migrate your data and queries to a supported client such as Drizzle ORM. Remove the integration from `astro.config.*` and run `pnpm remove @astrojs/db` to clear the dependency from `package.json`.

```diff
   "dependencies": {
-    "@astrojs/db": "^0.18.0",
     "astro": "^7.0.0"
   }
```

## Running Astro Doctor

```bash
# One-time scan
pnpm dlx @santi020k/astro-doctor@latest

# Scan a workspace app from its project root
pnpm dlx @santi020k/astro-doctor@latest --dir apps/site

# Install the agent skill (once you have a scan)
pnpm dlx @santi020k/astro-doctor@latest install
```

## Using in CI (GitHub Actions)

Pass `--format github` for workflow annotations on scans and optional analysis commands.
The deepest selected workspace project owns each file. Enable `--require-files` on a full
scan to catch empty checkouts. Changed-file scans may be empty.

For pull requests, check out the base revision as well and give the workflow
`contents: read` and `pull-requests: write` permissions if it posts comments.

```yaml
- uses: actions/checkout@v7
  with:
    fetch-depth: 0
- uses: santi020k/astro-doctor@v2
  with:
    diff-only: true
```

## Configuration

Create `doctor.config.ts` in your project root:

```ts
import type { AstroDoctorConfig } from '@santi020k/astro-doctor'

export default {
  preset: 'recommended',
  rules: {
    'astro-doctor/no-client-load-overuse': 'error'
  }
} satisfies AstroDoctorConfig
```

## Credits

Astro Doctor is inspired by **[react-doctor](https://github.com/millionco/react-doctor)** by Million Software, Inc.
The same diagnostic philosophy, the same agent skill pattern — brought to Astro.

Linting and formatting powered by [Pawl](https://pawl.santi020k.com) with [`@santi020k/pawl-policy`](https://www.npmjs.com/package/@santi020k/pawl-policy).
