export type RuleCategory = 'performance' | 'accessibility' | 'security' | 'best-practices' | 'architecture'
export type Severity = 'error' | 'warn'
export type RuleExampleLanguage = 'astro' | 'json' | 'text' | 'typescript'

export interface RuleExample {
  readonly label: string
  readonly code: string
  readonly language?: RuleExampleLanguage
}

export interface Rule {
  readonly id: string
  readonly name: string
  readonly slug: string
  readonly category: RuleCategory
  readonly severity: Severity
  readonly description: string
  readonly why: string
  readonly reference?: {
    readonly label: string
    readonly href: string
  }
  readonly bad: RuleExample
  readonly good: RuleExample
  readonly options?: readonly string[]
}

export interface ProjectAuditRule extends Rule {
  readonly preset: 'recommended' | 'strict' | 'opt-in'
}

export const RULES: readonly Rule[] = [
  {
    id: 'astro-doctor/no-client-load-overuse',
    name: 'no-client-load-overuse',
    slug: 'no-client-load-overuse',
    category: 'performance',
    severity: 'warn',
    description: 'Limit the number of islands that hydrate immediately with client:load.',
    why: 'The default limit is one client:load per file. Each additional island competes for main thread time at startup. Keep client:load for essential interactions and use client:idle or client:visible for less urgent work. The rule skips directly imported Astro components. In ESLint, set max to change the limit or use max: 0 to report each occurrence. Changing the severity in Doctor config preserves the default limit.',
    bad: {
      label: 'Both islands hydrate immediately',
      code: `---
import Menu from '../components/Menu.tsx'
import Gallery from '../components/Gallery.tsx'
---
<Menu client:load />
<Gallery client:load />`
    },
    good: {
      label: 'Load the menu immediately and hydrate the gallery when it becomes visible',
      code: `---
import Menu from '../components/Menu.tsx'
import Gallery from '../components/Gallery.tsx'
---
<Menu client:load />
<Gallery client:visible />`
    }
  },
  {
    id: 'astro-doctor/no-hydration-in-loop',
    name: 'no-hydration-in-loop',
    slug: 'no-hydration-in-loop',
    category: 'performance',
    severity: 'warn',
    description: 'Review islands created inside map() and flatMap() callbacks.',
    why: 'A client directive inside a loop creates a separate island for each item. When rows share state or controls, hydrating the list once can reduce startup work. Separate islands can still make sense for long lists where only a few rows become visible.',
    reference: {
      label: 'How client islands work',
      href: 'https://docs.astro.build/en/concepts/islands/#client-islands'
    },
    bad: {
      label: 'Each search result hydrates separately',
      code: `---
import Result from '../components/Result.tsx'
const { results } = Astro.props
---
{results.map(result => <Result client:idle {result} />)}`
    },
    good: {
      label: 'Hydrate the list and manage selection in one place',
      code: `---
import ResultList from '../components/ResultList.tsx'
const { results } = Astro.props
---
<ResultList client:idle {results} />`
    }
  },
  {
    id: 'astro-doctor/no-fetch-waterfall',
    name: 'no-fetch-waterfall',
    slug: 'no-fetch-waterfall',
    category: 'performance',
    severity: 'warn',
    description: 'Start independent fetch requests together in Astro frontmatter.',
    why: 'Each await delays the next request. The rule checks consecutive fetch calls and skips pairs where the second uses a value from the first. Use Promise.all() when both requests can safely run at the same time. Keep them sequential when the order matters.',
    reference: {
      label: 'Fetching data in Astro',
      href: 'https://docs.astro.build/en/guides/data-fetching/#fetch-in-astro'
    },
    bad: {
      label: 'The venues request waits for the events request to finish',
      code: `---
const events = await fetch('https://api.example.com/events')
const venues = await fetch('https://api.example.com/venues')
---`
    },
    good: {
      label: 'Start both requests before waiting for the responses',
      code: `---
const [events, venues] = await Promise.all([
  fetch('https://api.example.com/events'),
  fetch('https://api.example.com/venues')
])
---`
    }
  },
  {
    id: 'astro-doctor/no-collection-refetch',
    name: 'no-collection-refetch',
    slug: 'no-collection-refetch',
    category: 'performance',
    severity: 'warn',
    description: 'Reuse collection entries from getStaticPaths() when rendering each page.',
    why: 'A dynamic route can pass the matching entry to each page through props. This avoids loading and searching the full collection for every generated page. The rule compares unfiltered getCollection() calls with the same static collection name. It also catches repeated top-level queries in page frontmatter.',
    reference: {
      label: 'Passing data from getStaticPaths() through props',
      href: 'https://docs.astro.build/en/reference/routing-reference/#data-passing-with-props'
    },
    bad: {
      label: 'Each post page loads the blog collection again',
      code: `---
import { getCollection } from 'astro:content'

export const getStaticPaths = async () => {
  const posts = await getCollection('blog')
  return posts.map(post => ({ params: { id: post.id } }))
}

const posts = await getCollection('blog')
const post = posts.find(entry => entry.id === Astro.params.id)
---
<p>{post?.data.title}</p>`
    },
    good: {
      label: 'Pass each post alongside its route parameters',
      code: `---
import { getCollection } from 'astro:content'

export const getStaticPaths = async () => {
  const posts = await getCollection('blog')
  return posts.map(post => ({
    params: { id: post.id },
    props: { post }
  }))
}

const { post } = Astro.props
---
<p>{post.data.title}</p>`
    }
  },
  {
    id: 'astro-doctor/use-astro-image',
    name: 'use-astro-image',
    slug: 'use-astro-image',
    category: 'performance',
    severity: 'warn',
    description: 'Use <Image> or <Picture> from astro:assets for images that need optimization.',
    why: 'Astro can optimize images at build time. This rule skips placeholders without src and accepts SVGs when every source is an SVG and the dimensions resolve to positive integers. A size map must cover every value of a locally declared prop union. For example, a map containing only sm leaves the width undefined when size can also be lg. It also accepts static sizes with a width-based srcset or generated srcSet.attribute. Set allowDimensionedSvg or allowResponsive to false in Doctor or ESLint config to check those cases too. For prepared assets, optimizedPaths accepts exact public paths or directory paths ending in a slash. Each optimizedHelpers entry identifies a named import by its module (from) and export (name). Alt text checks still apply.',
    bad: {
      label: 'Raw <img> tag',
      code: `---
---
<img src="/hero.png" alt="Hero image" />`
    },
    good: {
      label: '<Image> from astro:assets',
      code: `---
import { Image } from 'astro:assets'
import hero from '../assets/hero.png'
---
<Image src={hero} alt="Hero image" width={800} height={400} />`
    }
  },
  {
    id: 'astro-doctor/require-image-dimensions',
    name: 'require-image-dimensions',
    slug: 'require-image-dimensions',
    category: 'performance',
    severity: 'warn',
    description: 'Require dimensions for public and remote astro:assets images.',
    why: 'Astro can infer dimensions for imported images from src/, but it cannot analyze files served from public/ and needs dimensions or enabled inferSize for remote images. Aliased Image and Picture imports from astro:assets are recognized; unrelated components are ignored. Missing dimensions can cause layout shift while the image loads.',
    bad: {
      label: 'Public image without dimensions',
      code: `---
import { Image } from 'astro:assets'
---
<Image src="/hero.png" alt="Hero image" />`
    },
    good: {
      label: 'Public image with dimensions',
      code: `---
import { Image } from 'astro:assets'
---
<Image src="/hero.png" alt="Hero image" width="1200" height="630" />

<Image src="https://cdn.example.com/hero.png" alt="Hero image" inferSize />`
    }
  },
  {
    id: 'astro-doctor/no-conflicting-image-priority',
    name: 'no-conflicting-image-priority',
    slug: 'no-conflicting-image-priority',
    category: 'performance',
    severity: 'warn',
    description: 'Avoid combining lazy loading with high fetch priority on the same image.',
    why: 'Lazy loading can delay a request even when the browser receives a high priority hint. The rule checks <img> and the Image and Picture components from astro:assets, which default to lazy loading unless you set priority. That prop also sets fetchpriority to high unless you override it. The rule skips unresolved values. Choose which hint to keep based on where the image appears.',
    reference: {
      label: 'How Astro sets image priority',
      href: 'https://docs.astro.build/en/reference/modules/astro-assets/#priority'
    },
    bad: {
      label: 'Both images request high priority while deferring the download',
      code: `---
import { Image, Picture } from 'astro:assets'
import hero from '../assets/hero.jpg'
import detail from '../assets/detail.jpg'
---
<Image src={hero} alt="Snowy peaks" priority loading="lazy" />
<Picture src={detail} alt="Trail map" loading="lazy" fetchpriority="high" />`
    },
    good: {
      label: 'Prioritize the hero and defer the map below the fold',
      code: `---
import { Image, Picture } from 'astro:assets'
import hero from '../assets/hero.jpg'
import detail from '../assets/detail.jpg'
---
<Image src={hero} alt="Snowy peaks" priority />
<Picture src={detail} alt="Trail map" loading="lazy" />`
    }
  },
  {
    id: 'astro-doctor/no-missing-alt',
    name: 'no-missing-alt',
    slug: 'no-missing-alt',
    category: 'accessibility',
    severity: 'error',
    description: 'All <img>, <Image>, and <Picture> elements must include an alt attribute.',
    why: 'Missing alt text leaves screen-reader users with no context for images. An empty alt="" is only acceptable for decorative images that carry no information.',
    bad: {
      label: 'No alt attribute',
      code: `---
import { Image } from 'astro:assets'
import logo from '../assets/logo.png'
---
<Image src={logo} width={120} height={40} />`
    },
    good: {
      label: 'Descriptive alt text',
      code: `---
import { Image } from 'astro:assets'
import logo from '../assets/logo.png'
---
<Image src={logo} alt="Astro Doctor logo" width={120} height={40} />`
    }
  },
  {
    id: 'astro-doctor/no-set-html',
    name: 'no-set-html',
    slug: 'no-set-html',
    category: 'security',
    severity: 'warn',
    description: 'Avoid set:html to prevent cross-site scripting (XSS) vulnerabilities.',
    why: 'set:html injects raw HTML into the DOM without escaping. Any user-controlled or third-party content rendered this way is an XSS vector. Use Astro\'s JSX interpolation, which escapes by default. JSON-LD data scripts are accepted when they use type="application/ld+json".',
    bad: {
      label: 'Unsanitized HTML injection',
      code: `---
const userContent = await fetchUserBio()
---
<div set:html={userContent} />`
    },
    good: {
      label: 'Escaped interpolation or JSON-LD data',
      code: String.raw`---
const plainTextContent = 'Example'
const structuredData = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Example',
}).replace(/</g, '\\u003c')
---
{/* Escaped by default */}
<p>{plainTextContent}</p>

{/* Non-executable structured data */}
<script type="application/ld+json" set:html={structuredData}></script>`
    }
  },
  {
    id: 'astro-doctor/no-public-secret-env',
    name: 'no-public-secret-env',
    slug: 'no-public-secret-env',
    category: 'security',
    severity: 'warn',
    description: 'Warn when PUBLIC_ environment variables appear to contain secrets.',
    why: 'Astro exposes PUBLIC_ variables to client code. The rule looks for TOKEN, SECRET, PASSWORD, PRIVATE or KEY as whole name segments in dot access, static bracket access and destructuring. The CLI also checks .env.example. PUBLIC_TURNSTILE_SITE_KEY is the one explicit exception because the widget uses it in the browser. Keep the Turnstile secret key on the server.',
    bad: {
      label: 'Secret-looking public env variable',
      code: `---
const apiKey = import.meta.env.PUBLIC_API_KEY
---
<p>{apiKey}</p>`
    },
    good: {
      label: 'Server-only secret',
      code: `---
const apiKey = import.meta.env.API_KEY
const publicUrl = import.meta.env.PUBLIC_API_URL
---
<p>{publicUrl}</p>`
    }
  },
  {
    id: 'astro-doctor/prefer-class-list',
    name: 'prefer-class-list',
    slug: 'prefer-class-list',
    category: 'best-practices',
    severity: 'warn',
    description: 'Use class:list to combine complete class names and conditional classes.',
    why: 'class:list handles spacing and optional classes when you combine several names. Interpolation within a single name is fine, even alongside a fixed class. For example, a variant can complete the name btn-primary.',
    bad: {
      label: 'The template string has to manage spacing for an optional class',
      code: `---
const isActive = true
const variant = 'primary'
---
<button class={\`btn btn-\${variant} \${isActive ? 'btn-active' : ''}\`}>
  Click me
</button>`
    },
    good: {
      label: 'Keep the variant together and let class:list handle the optional class',
      code: `---
const isActive = true
const variant = 'primary'
---
<button class:list={['btn', \`btn-\${variant}\`, { 'btn-active': isActive }]}>
  Click me
</button>`
    }
  },
  {
    id: 'astro-doctor/no-blocking-script',
    name: 'no-blocking-script',
    slug: 'no-blocking-script',
    category: 'performance',
    severity: 'warn',
    description: 'Keep external scripts from blocking HTML parsing.',
    why: 'A classic external script can pause HTML parsing. Deferring a library alone can let an earlier deferred script or a later inline script run before the library loads. The rule withholds the defer suggestion in those cases, including a later script populated by set:html. Explicit defer={false} or async={false} does not enable that loading strategy. Check dependencies across components too. Astro bundles local relative scripts as modules when src is their only attribute.',
    bad: {
      label: 'The browser pauses parsing to load and run this public script',
      code: `<script is:inline src="/analytics.js"></script>`
    },
    good: {
      label: 'Defer the public script and let Astro bundle the local script',
      code: `<script is:inline src="/analytics.js" defer></script>
<script src="../scripts/menu.ts"></script>`
    }
  },
  {
    id: 'astro-doctor/no-unprocessed-script-surprises',
    name: 'no-unprocessed-script-surprises',
    slug: 'no-unprocessed-script-surprises',
    category: 'performance',
    severity: 'warn',
    description: 'Warn when script attributes opt out of Astro script processing.',
    why: 'Astro bundles and deduplicates scripts with no attributes or just src. Attributes such as type, defer, async or data-* can turn off processing. The rule accepts explicit is:inline scripts and JSON-LD. The define:vars directive also signals intentional inline execution. The rule still checks other attributes on that script.',
    bad: {
      label: 'Accidentally unprocessed script',
      code: `---
---
<script type="module">
  console.log('This is not processed by Astro')
</script>`
    },
    good: {
      label: 'Bundle ordinary code and pass theme data to an inline script',
      code: `---
const theme = 'dark'
---
<script>
  console.log('Bundled, deduped, and processed by Astro')
</script>

<script define:vars={{ theme }}>
  document.documentElement.dataset.theme = theme
</script>`
    }
  },
  {
    id: 'astro-doctor/no-missing-lang',
    name: 'no-missing-lang',
    slug: 'no-missing-lang',
    category: 'accessibility',
    severity: 'error',
    description: 'Require a lang attribute on the <html> element.',
    why: 'Screen readers and search engines use the lang attribute to determine page language and apply the correct pronunciation rules or translation hints. A missing lang attribute is a WCAG 2.1 Level A failure (Success Criterion 3.1.1).',
    bad: {
      label: 'Missing lang attribute',
      code: `---
---
<html>
  <head><title>My Astro Site</title></head>
  <body>...</body>
</html>`
    },
    good: {
      label: 'lang attribute set',
      code: `---
---
<html lang="en">
  <head><title>My Astro Site</title></head>
  <body>...</body>
</html>`
    }
  },
  {
    id: 'astro-doctor/require-island-fallback',
    name: 'require-island-fallback',
    slug: 'require-island-fallback',
    category: 'accessibility',
    severity: 'warn',
    description: 'Require fallback content for client-only and deferred server islands.',
    why: 'client:only skips server rendering, and server:defer renders later on demand. Fallback content gives users immediate context instead of leaving an empty region while the island loads.',
    bad: {
      label: 'Island with no fallback',
      code: `---
import Chart from '../components/Chart.tsx'
---
<Chart client:only="react" />`
    },
    good: {
      label: 'Island with fallback content',
      code: `---
import Chart from '../components/Chart.tsx'
---
<Chart client:only="react">
  <div slot="fallback">Loading chart...</div>
</Chart>`
    }
  },
  {
    id: 'astro-doctor/no-astro-component-hydration',
    name: 'no-astro-component-hydration',
    slug: 'no-astro-component-hydration',
    category: 'best-practices',
    severity: 'warn',
    description: 'Remove client directives from directly imported .astro components.',
    why: 'Astro components render HTML and have no client runtime to hydrate. For interactivity, add a <script> inside the Astro component or apply the client directive to a UI framework component.',
    bad: {
      label: 'The client directive targets the Astro wrapper',
      code: `---
import Card from '../components/Card.astro'
import Counter from '../components/Counter.tsx'
---
<Card client:visible>
  <Counter />
</Card>`
    },
    good: {
      label: 'Hydrate the interactive counter inside the card',
      code: `---
import Card from '../components/Card.astro'
import Counter from '../components/Counter.tsx'
---
<Card>
  <Counter client:visible />
</Card>`
    }
  },
  {
    id: 'astro-doctor/no-non-serializable-island-props',
    name: 'no-non-serializable-island-props',
    slug: 'no-non-serializable-island-props',
    category: 'best-practices',
    severity: 'warn',
    description: 'Keep functions out of props sent to hydrated framework components.',
    why: 'Astro serializes props for components with a client directive. A server function cannot travel to the browser as an executable callback. The rule checks inline functions and local definitions, including functions nested in arrays, objects and spread props.',
    reference: {
      label: 'Supported props for interactive framework components',
      href: 'https://docs.astro.build/en/guides/framework-components/#passing-props-to-framework-components'
    },
    bad: {
      label: 'The island receives a formatting function defined on the server',
      code: `---
import Price from '../components/Price.tsx'
const format = (amount: number) => amount.toFixed(2)
---
<Price client:visible amount={12.5} {format} />`
    },
    good: {
      label: 'Pass the amount and precision so Price can format the value itself',
      code: `---
import Price from '../components/Price.tsx'
---
<Price client:visible amount={12.5} precision={2} />`
    }
  },
  {
    id: 'astro-doctor/no-prerender-mismatch',
    name: 'no-prerender-mismatch',
    slug: 'no-prerender-mismatch',
    category: 'best-practices',
    severity: 'warn',
    description: 'Avoid exporting getStaticPaths() alongside prerender = false.',
    why: 'Astro uses getStaticPaths() to generate dynamic routes at build time. With prerender set to false, Astro resolves the route at request time and ignores the list of paths. Enable prerendering to generate those paths, or remove getStaticPaths() and read Astro.params on demand.',
    reference: {
      label: 'On-demand dynamic routes',
      href: 'https://docs.astro.build/en/guides/routing/#on-demand-dynamic-routes'
    },
    bad: {
      label: 'The on-demand route ignores its list of cities',
      code: `---
export const prerender = false
export const getStaticPaths = () =>
  ['london', 'paris'].map(city => ({ params: { city } }))
---
<p>{Astro.params.city}</p>`
    },
    good: {
      label: 'Generate a page for each listed city at build time',
      code: `---
export const prerender = true
export const getStaticPaths = () =>
  ['london', 'paris'].map(city => ({ params: { city } }))
---
<p>{Astro.params.city}</p>`
    }
  },
  {
    id: 'astro-doctor/no-browser-globals-in-frontmatter',
    name: 'no-browser-globals-in-frontmatter',
    slug: 'no-browser-globals-in-frontmatter',
    category: 'best-practices',
    severity: 'warn',
    description: 'Avoid unguarded browser globals in Astro frontmatter.',
    why: 'Frontmatter runs at build time or on the server, where reading window or document can throw. Move browser work into a client script or a hydrated component. The rule recognizes common typeof checks and import.meta.env.SSR guards.',
    reference: {
      label: 'Troubleshooting window and document errors in Astro',
      href: 'https://docs.astro.build/en/guides/troubleshooting/#document-or-window-is-not-defined'
    },
    bad: {
      label: 'The server tries to measure the browser viewport',
      code: `---
const width = window.innerWidth
---
<output>{width}</output>`
    },
    good: {
      label: 'Measure the viewport in a client script',
      code: `<output id="width"></output>
<script>
  const output = document.getElementById('width')
  if (output) output.textContent = String(window.innerWidth)
</script>`
    }
  },
  {
    id: 'astro-doctor/no-duplicate-navigation-listeners',
    name: 'no-duplicate-navigation-listeners',
    slug: 'no-duplicate-navigation-listeners',
    category: 'best-practices',
    severity: 'warn',
    description: 'Avoid adding persistent window or document listeners on every navigation.',
    why: 'With ClientRouter, astro:page-load runs after each navigation and can register duplicate handlers. Register a shared handler once or clean up page-specific listeners before each swap. Call removeEventListener after registration with the same target, event, handler and capture setting. Removing a fresh callback before adding it leaves the previous callback active. The rule recognizes signal and once options in object literals and local constants. It also recognizes a persistent script-level flag set before registration. A flag recreated inside the callback cannot prevent duplicates.',
    reference: {
      label: 'When Astro fires the page load event',
      href: 'https://docs.astro.build/en/guides/view-transitions/#astropage-load'
    },
    bad: {
      label: 'Every navigation adds another resize handler',
      code: `<script>
  document.addEventListener('astro:page-load', () => {
    window.addEventListener('resize', () => {
      document.documentElement.dataset.width = String(window.innerWidth)
    })
  })
</script>`
    },
    good: {
      label: 'Register the resize handler once and update each new page',
      code: `<script>
  const updateWidth = () => {
    document.documentElement.dataset.width = String(window.innerWidth)
  }
  window.addEventListener('resize', updateWidth)
  document.addEventListener('astro:page-load', updateWidth)
</script>`
    }
  },
  {
    id: 'astro-doctor/no-process-env',
    name: 'no-process-env',
    slug: 'no-process-env',
    category: 'best-practices',
    severity: 'warn',
    description: 'Disallow process.env in Astro files — use import.meta.env instead.',
    why: "process.env is a Node.js-specific API that does not work in client-side contexts. import.meta.env is Astro's standard for environment variables: it works in both server and client code, respects the PUBLIC_ prefix for client-safe exposure, and is type-safe with the Astro env schema.",
    bad: {
      label: 'Using process.env',
      code: `---
const apiKey = process.env.API_KEY
const publicUrl = process.env.PUBLIC_SITE_URL
---
<p>{publicUrl}</p>`
    },
    good: {
      label: 'Using import.meta.env',
      code: `---
const apiKey = import.meta.env.API_KEY
const publicUrl = import.meta.env.PUBLIC_SITE_URL
---
<p>{publicUrl}</p>`
    }
  },
  {
    id: 'astro-doctor/prefer-content-collections',
    name: 'prefer-content-collections',
    slug: 'prefer-content-collections',
    category: 'best-practices',
    severity: 'warn',
    description: 'Consider content collections for Markdown, MDX and Markdoc glob imports.',
    why: 'Astro 6 removed Astro.glob(). A collection schema validates frontmatter and gives getCollection() typed results. With import.meta.glob(), a collection is optional. Keep direct imports if your page needs module helpers such as rawContent(), compiledContent() or getHeadings(). The rule checks file extensions, including brace patterns such as *.{md,mdx}.',
    reference: {
      label: 'Migrating from Astro.glob()',
      href: 'https://docs.astro.build/en/guides/upgrade-to/v6/#removed-astroglob'
    },
    bad: {
      label: 'Using Astro.glob()',
      code: `---
const posts = await Astro.glob('../content/blog/*.md')
---
<ul>
  {posts.map(post => (
    <li>{post.frontmatter.title}</li>
  ))}
</ul>`
    },
    good: {
      label: 'Using Content Collections',
      code: `---
import { getCollection } from 'astro:content'

const posts = await getCollection('blog', ({ data }) => !data.draft)
---
<ul>
  {posts.map(post => (
    <li>{post.data.title}</li>
  ))}
</ul>`
    }
  }
]

export const PROJECT_AUDIT_RULES: readonly ProjectAuditRule[] = [
  {
    id: 'astro-doctor/no-disabled-origin-check',
    name: 'no-disabled-origin-check',
    slug: 'no-disabled-origin-check',
    category: 'security',
    severity: 'warn',
    preset: 'recommended',
    description: "Keep Astro's built-in CSRF origin check enabled.",
    why: 'Astro checks the Origin header for on-demand rendered pages to help prevent cross-site request forgery. Setting security.checkOrigin to false removes that protection from form submissions and other state-changing requests unless the application supplies an equivalent defense.',
    bad: {
      label: 'Origin checking disabled',
      language: 'typescript',
      code: `import { defineConfig } from 'astro/config'

export default defineConfig({
  security: {
    checkOrigin: false,
  },
})`
    },
    good: {
      label: "Use Astro's secure default",
      language: 'typescript',
      code: `import { defineConfig } from 'astro/config'

export default defineConfig({
  security: {
    checkOrigin: true,
  },
})`
    }
  },
  {
    id: 'astro-doctor/no-insecure-session-cookie',
    name: 'no-insecure-session-cookie',
    slug: 'no-insecure-session-cookie',
    category: 'security',
    severity: 'warn',
    preset: 'recommended',
    description: 'Keep secure, HTTP-only, same-site session cookie protections enabled.',
    why: 'Astro session cookies are secure, HTTP-only, and same-site by default. Explicitly disabling those properties can expose a session identifier to client-side scripts, insecure transport, or cross-site requests.',
    bad: {
      label: 'Session cookie protections disabled',
      language: 'typescript',
      code: `export default defineConfig({
  session: {
    cookie: {
      secure: false,
      httpOnly: false,
      sameSite: false,
    },
  },
})`
    },
    good: {
      label: 'Keep the secure defaults',
      language: 'typescript',
      code: `export default defineConfig({
  session: {
    cookie: {
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
    },
  },
})`
    }
  },
  {
    id: 'astro-doctor/no-open-allowed-domains',
    name: 'no-open-allowed-domains',
    slug: 'no-open-allowed-domains',
    category: 'security',
    severity: 'warn',
    preset: 'recommended',
    description: 'Configure explicit trusted host patterns instead of allowing every domain.',
    why: 'An empty allowed-domain pattern matches every host and defeats the protection that security.allowedDomains is intended to provide. List the exact hostnames or constrained wildcard patterns that should be trusted.',
    bad: {
      label: 'Every domain is allowed',
      language: 'typescript',
      code: `export default defineConfig({
  security: {
    allowedDomains: [{}],
  },
})`
    },
    good: {
      label: 'Allow an explicit trusted hostname',
      language: 'typescript',
      code: `export default defineConfig({
  security: {
    allowedDomains: [
      { hostname: 'www.example.com', protocol: 'https' },
    ],
  },
})`
    }
  },
  {
    id: 'astro-doctor/no-legacy-astro-7-experimental-flags',
    name: 'no-legacy-astro-7-experimental-flags',
    slug: 'no-legacy-astro-7-experimental-flags',
    category: 'best-practices',
    severity: 'warn',
    preset: 'recommended',
    description: 'Migrate experimental configuration fields removed or stabilized in Astro 7.',
    why: 'Astro 7 removed the experimental wrappers for advanced routing, caching, logging, route rules, queued rendering, and the Rust compiler. Leaving these fields under experimental can make an upgrade fail validation or silently miss the intended configuration.',
    bad: {
      label: 'Astro 6 experimental configuration',
      language: 'typescript',
      code: `export default defineConfig({
  experimental: {
    advancedRouting: true,
    cache: { provider: memoryCache() },
    routeRules: {},
    rustCompiler: true,
  },
})`
    },
    good: {
      label: 'Astro 7 stable configuration',
      language: 'typescript',
      code: `export default defineConfig({
  cache: { provider: memoryCache() },
  routeRules: {},
})`
    }
  },
  {
    id: 'astro-doctor/no-legacy-astro-7-markdown',
    name: 'no-legacy-astro-7-markdown',
    slug: 'no-legacy-astro-7-markdown',
    category: 'best-practices',
    severity: 'warn',
    preset: 'recommended',
    description: 'Move legacy Markdown plugin options into a processor in Astro 7 and later.',
    why: 'Astro 7 changed its default Markdown processor. Nonempty remarkPlugins, rehypePlugins, and remarkRehype settings directly under markdown now require a separate package. To keep these plugins, run pnpm add @astrojs/markdown-remark and pass the options to unified().',
    bad: {
      label: 'A remark plugin configured directly under markdown',
      language: 'typescript',
      code: `import { defineConfig } from 'astro/config'
import remarkToc from 'remark-toc'

export default defineConfig({
  markdown: { remarkPlugins: [remarkToc] },
})`
    },
    good: {
      label: 'Configure the plugin on the unified processor',
      language: 'typescript',
      code: `import { unified } from '@astrojs/markdown-remark'
import { defineConfig } from 'astro/config'
import remarkToc from 'remark-toc'

export default defineConfig({
  markdown: {
    processor: unified({ remarkPlugins: [remarkToc] }),
  },
})`
    }
  },
  {
    id: 'astro-doctor/no-removed-astro-db',
    name: 'no-removed-astro-db',
    slug: 'no-removed-astro-db',
    category: 'best-practices',
    severity: 'warn',
    preset: 'recommended',
    description: 'Replace the @astrojs/db integration in projects using Astro 7 or later.',
    why: 'Astro 7 removed Astro DB. Migrate your schema, data, and queries to a supported database client such as Drizzle ORM. Remove the integration from astro.config and the package from dependencies or devDependencies in package.json.',
    bad: {
      label: 'The project still depends on Astro DB',
      language: 'json',
      code: `{
  "dependencies": {
    "astro": "^7.0.0",
    "@astrojs/db": "^0.18.0"
  }
}`
    },
    good: {
      label: 'After migrating local storage to the built-in node:sqlite module on Node.js',
      language: 'json',
      code: `{
  "dependencies": {
    "astro": "^7.0.0"
  }
}`
    }
  },
  {
    id: 'astro-doctor/prefer-env-schema',
    name: 'prefer-env-schema',
    slug: 'prefer-env-schema',
    category: 'best-practices',
    severity: 'warn',
    preset: 'recommended',
    description: 'Define an Astro env schema for documented variables used by the app.',
    why: 'An env schema gives server and client imports types and validation. This audit looks for names from .env.example that the app reads through import.meta.env or process.env under its configured srcDir. An empty or partial schema triggers advice for each documented name the app reads that is missing from the schema. A computed schema is left alone if coverage cannot be determined. Variables used only by deployment scripts or tooling outside that directory do not trigger this advice.',
    bad: {
      label: 'The app reads two documented variables without a schema',
      language: 'text',
      code: `# .env.example
DATABASE_URL=
PUBLIC_API_URL=

# src/lib/settings.ts
const database = import.meta.env.DATABASE_URL
const api = import.meta.env.PUBLIC_API_URL`
    },
    good: {
      label: 'Validate documented variables in astro.config.ts',
      language: 'typescript',
      code: `import { defineConfig, envField } from 'astro/config'

export default defineConfig({
  env: {
    schema: {
      DATABASE_URL: envField.string({ context: 'server', access: 'secret' }),
      PUBLIC_API_URL: envField.string({ context: 'client', access: 'public' }),
    },
  },
})`
    }
  },
  {
    id: 'astro-doctor/prefer-pnpm',
    name: 'prefer-pnpm',
    slug: 'prefer-pnpm',
    category: 'best-practices',
    severity: 'warn',
    preset: 'opt-in',
    description: 'Use pnpm consistently and remove competing package-manager lockfiles.',
    why: 'Declaring pnpm in packageManager makes local development and CI use the same package-manager version. Keeping npm, Yarn, or Bun lockfiles alongside pnpm-lock.yaml can produce different dependency graphs and non-reproducible installs.',
    bad: {
      label: 'Package manager is unspecified or competing lockfiles exist',
      language: 'json',
      code: `{
  "name": "my-astro-project"
}

# package-lock.json also exists`
    },
    good: {
      label: 'Declare pnpm and keep only its lockfile',
      language: 'json',
      code: `{
  "name": "my-astro-project",
  "packageManager": "pnpm@10.34.3"
}

# pnpm-lock.yaml`
    }
  },
  {
    id: 'astro-doctor/require-action-input-schema',
    name: 'require-action-input-schema',
    slug: 'require-action-input-schema',
    category: 'security',
    severity: 'warn',
    preset: 'recommended',
    description: 'Validate untrusted Astro Action input before the handler runs.',
    why: 'Astro Actions are public endpoints. An input schema rejects malformed or unexpected request data before it reaches application logic and gives the handler typed input.',
    bad: {
      label: 'Handler consumes input without validation',
      language: 'typescript',
      code: `export const server = {
  createUser: defineAction({
    handler: async (input) => createUser(input),
  }),
}`
    },
    good: {
      label: 'Validate input with a schema',
      language: 'typescript',
      code: `import { z } from 'astro:schema'

export const server = {
  createUser: defineAction({
    input: z.object({
      email: z.string().email(),
    }),
    handler: async ({ email }) => createUser({ email }),
  }),
}`
    }
  },
  {
    id: 'astro-doctor/require-client-router-script-lifecycle',
    name: 'require-client-router-script-lifecycle',
    slug: 'require-client-router-script-lifecycle',
    category: 'best-practices',
    severity: 'warn',
    preset: 'strict',
    description: 'Initialize scripts on astro:page-load when using ClientRouter.',
    why: 'ClientRouter navigation swaps page content without reloading the document, so DOMContentLoaded only initializes the first page. Astro emits astro:page-load after the initial load and every client-side navigation.',
    bad: {
      label: 'Only initializes after the first document load',
      code: `<script>
  document.addEventListener('DOMContentLoaded', initialize)
</script>`
    },
    good: {
      label: 'Initializes after every routed page load',
      code: `<script>
  document.addEventListener('astro:page-load', initialize)
</script>`
    }
  },
  {
    id: 'astro-doctor/require-content-config',
    name: 'require-content-config',
    slug: 'require-content-config',
    category: 'best-practices',
    severity: 'warn',
    preset: 'recommended',
    description: 'Add a content config when src/content contains entries.',
    why: 'A content config defines collections and schemas so Astro can type and validate entries. This check looks for content files such as Markdown, MDX, JSON, YAML or TOML under src/content. TypeScript modules and tests alone do not trigger it.',
    bad: {
      label: 'Content entries exist without src/content.config.ts',
      language: 'text',
      code: `src/
  content/
    blog/
      first-post.md`
    },
    good: {
      label: 'Define and export the collection',
      language: 'typescript',
      code: `import { defineCollection, z } from 'astro:content'

const blog = defineCollection({
  schema: z.object({
    title: z.string(),
  }),
})

export const collections = { blog }`
    }
  },
  {
    id: 'astro-doctor/require-fetch-default-export',
    name: 'require-fetch-default-export',
    slug: 'require-fetch-default-export',
    category: 'best-practices',
    severity: 'warn',
    preset: 'recommended',
    description: 'Require a default export from Astro 7 advanced-routing entrypoints.',
    why: 'Astro 7 reserves src/fetch.ts, src/fetch.js, src/fetch.mjs, and src/fetch.mts for advanced routing. A utility module using one of these names without a default export is loaded as a routing entrypoint and can break development or production startup.',
    bad: {
      label: 'Reserved file contains only a named utility export',
      language: 'typescript',
      code: `// src/fetch.ts
export const fetchJson = async (url: string) => {
  const response = await fetch(url)
  return response.json()
}`
    },
    good: {
      label: 'Export an advanced-routing handler',
      language: 'typescript',
      code: `// src/fetch.ts
import type { Fetchable } from 'astro'
import { astro, FetchState } from 'astro/fetch'

export default {
  async fetch(request) {
    return astro(new FetchState(request))
  },
} satisfies Fetchable`
    }
  },
  {
    id: 'astro-doctor/require-server-adapter',
    name: 'require-server-adapter',
    slug: 'require-server-adapter',
    category: 'best-practices',
    severity: 'warn',
    preset: 'strict',
    description: 'Configure an adapter for on-demand rendering.',
    why: 'Astro needs an adapter for server output, server islands using server:defer, and routes that export prerender = false. This check reports the first clear use in a project and skips integrations that might supply an adapter. If your hosting platform injects one during deployment, you can disable this rule.',
    reference: {
      label: 'Choosing a server adapter',
      href: 'https://docs.astro.build/en/guides/on-demand-rendering/#server-adapters'
    },
    bad: {
      label: 'Server output without a deployment adapter',
      language: 'typescript',
      code: `export default { output: 'server' }`
    },
    good: {
      label: 'Standalone deployment with the Node.js adapter',
      language: 'typescript',
      code: `import node from '@astrojs/node'

export default {
  output: 'server',
  adapter: node({ mode: 'standalone' }),
}`
    }
  },
  {
    id: 'astro-doctor/require-sitemap-site',
    name: 'require-sitemap-site',
    slug: 'require-sitemap-site',
    category: 'best-practices',
    severity: 'warn',
    preset: 'recommended',
    description: 'Set an absolute site URL when using @astrojs/sitemap.',
    why: 'The sitemap integration builds absolute links from your deployed site URL. If site is missing, the integration skips sitemap generation. Set site to a URL beginning with http:// or https://. Astro Doctor skips values it cannot resolve statically.',
    reference: {
      label: 'Configuring the Astro sitemap integration',
      href: 'https://docs.astro.build/en/guides/integrations-guide/sitemap/#usage'
    },
    bad: {
      label: 'Sitemap enabled without a site URL',
      language: 'typescript',
      code: `import sitemap from '@astrojs/sitemap'

export default { integrations: [sitemap()] }`
    },
    good: {
      label: 'Use the public URL of the deployed site',
      language: 'typescript',
      code: `import sitemap from '@astrojs/sitemap'

export default {
  site: 'https://example.com',
  integrations: [sitemap()],
}`
    }
  }
]

export const ALL_RULES: readonly Rule[] = [...RULES, ...PROJECT_AUDIT_RULES]

export const RULE_BY_SLUG: Readonly<Partial<Record<string, Rule>>> = Object.fromEntries(
  ALL_RULES.map(rule => [rule.slug, rule])
)

const publicSecretEnvRule = RULES.find(rule => rule.id === 'astro-doctor/no-public-secret-env')
const projectAudits: ProjectAuditRule[] = [...PROJECT_AUDIT_RULES]

if (publicSecretEnvRule !== undefined) {
  projectAudits.push({
    ...publicSecretEnvRule,
    preset: 'recommended'
  })
}

export const PROJECT_AUDITS: readonly ProjectAuditRule[] = projectAudits

export const CATEGORY_LABELS: Record<RuleCategory, string> = {
  performance: 'Performance',
  accessibility: 'Accessibility',
  security: 'Security',
  'best-practices': 'Best Practices',
  architecture: 'Architecture'
}
