import type { RuleCategory } from '@santi020k/eslint-plugin-astro-doctor'
import {
  getAstroEcosystemRules,
  getAstroRuleCategory,
  getAstroRuleDescription,
  getAstroRuleDocUrl,
  rules
} from '@santi020k/eslint-plugin-astro-doctor'

import type { PresetName, RuleSeverity } from './presets.js'
import { getPresetRules } from './presets.js'
import { getProjectRuleMeta, PROJECT_RULES } from './project-rules.js'

interface RuleDetails {
  readonly why: string
  readonly bad: string
  readonly good: string
  readonly docs: string
}

interface RuleMetadata {
  readonly ruleId: string
  readonly source: 'template' | 'project' | 'both' | 'astro'
  readonly category: RuleCategory
  readonly description: string
  readonly docs?: string
}

export interface CatalogRule extends RuleMetadata {
  readonly severity: RuleSeverity
}

const RULE_DETAILS: Record<string, RuleDetails> = {
  'no-astro-component-hydration': {
    why: 'Astro renders .astro components to HTML on the server. Hydration directives apply to directly imported UI framework components. Move the directive to an interactive child or use a script.',
    bad: "---\nimport Card from './Card.astro'\n---\n<Card client:load />",
    good: "---\nimport Card from './Card.astro'\n---\n<Card />",
    docs: 'https://docs.astro.build/en/reference/directives-reference/#client-directives'
  },
  'no-blocking-script': {
    why: 'Astro bundles local scripts that only have a src attribute as modules. A classic script that bypasses processing can block HTML parsing while the browser downloads and runs it. If later inline code depends on the script, change their execution order together.',
    bad: '<script is:inline src="/analytics.js"></script>',
    good: '<script is:inline src="/analytics.js" defer></script>\n<script src="../scripts/local.js"></script>',
    docs: 'https://docs.astro.build/en/guides/client-side-scripts/#script-processing'
  },
  'no-browser-globals-in-frontmatter': {
    why: 'Frontmatter runs at build time or on the server. Move browser work to a client script or guard it so it only runs in the browser.',
    bad: '---\nconst width = window.innerWidth\n---',
    good: '<script>\n  const width = window.innerWidth\n</script>',
    docs: 'https://docs.astro.build/en/guides/troubleshooting/#document-or-window-is-not-defined'
  },
  'no-collection-refetch': {
    why: 'Reuse entries from an earlier getCollection() call. Pass each entry from getStaticPaths() through props to avoid searching the collection again on each generated page.',
    bad: "import { getCollection } from 'astro:content'\nexport const getStaticPaths = async () => (await getCollection('posts')).map(post => ({ params: { id: post.id } }))\nconst posts = await getCollection('posts')",
    good: "import { getCollection } from 'astro:content'\nexport const getStaticPaths = async () => (await getCollection('posts')).map(post => ({ params: { id: post.id }, props: { post } }))\nconst { post } = Astro.props",
    docs: 'https://docs.astro.build/en/reference/routing-reference/#data-passing-with-props'
  },
  'no-duplicate-navigation-listeners': {
    why: 'Astro navigation events can run repeatedly on the same document. A fresh handler on window or document accumulates unless you clean it up. Use a persistent guard to register once or clean up with an abort signal before the next swap.',
    bad: "<script>\n  document.addEventListener('astro:page-load', () => {\n    window.addEventListener('resize', () => updateLayout())\n  })\n</script>",
    good: "<script>\n  window.addEventListener('resize', updateLayout)\n  document.addEventListener('astro:page-load', updateLayout)\n</script>",
    docs: 'https://docs.astro.build/en/guides/view-transitions/#astropage-load'
  },
  'no-fetch-waterfall': {
    why: 'Consecutive awaited requests delay rendering. Start independent requests together with Promise.all() when their order does not matter.',
    bad: 'const events = await fetch(eventsUrl)\nconst venues = await fetch(venuesUrl)',
    good: 'const [events, venues] = await Promise.all([fetch(eventsUrl), fetch(venuesUrl)])',
    docs: 'https://docs.astro.build/en/guides/data-fetching/#fetch-in-astro'
  },
  'no-hydration-in-loop': {
    why: 'A client directive inside a map or flatMap callback creates one island per item. Consider rendering static rows or hydrating a single list when the items share state.',
    bad: '{results.map(result => <Result client:idle {result} />)}',
    good: '<ResultList client:idle {results} />',
    docs: 'https://docs.astro.build/en/concepts/islands/#client-islands'
  },
  'no-non-serializable-island-props': {
    why: 'Astro serializes island props for hydration. Browser code cannot call a server function passed this way. Pass data and define handlers inside the island.',
    bad: '<Price client:visible format={amount => amount.toFixed(2)} />',
    good: '<Price client:visible precision={2} />',
    docs: 'https://docs.astro.build/en/guides/framework-components/#passing-props-to-framework-components'
  },
  'no-prerender-mismatch': {
    why: 'Astro ignores getStaticPaths() on on-demand routes. Enable prerendering to generate the listed paths or remove getStaticPaths() and use Astro.params at request time.',
    bad: "export const prerender = false\nexport const getStaticPaths = () => [{ params: { id: 'home' } }]",
    good: "export const prerender = true\nexport const getStaticPaths = () => [{ params: { id: 'home' } }]",
    docs: 'https://docs.astro.build/en/guides/routing/#on-demand-dynamic-routes'
  },
  'no-conflicting-image-priority': {
    why: 'Lazy loading can delay an image request even when its fetch priority is high. Use priority for an above-the-fold Astro image or keep a below-the-fold image lazy with normal priority.',
    bad: '<Image src={hero} alt="Mountain trail" loading="lazy" priority />',
    good: '<Image src={hero} alt="Mountain trail" priority />',
    docs: 'https://docs.astro.build/en/reference/modules/astro-assets/#priority'
  },
  'no-disabled-origin-check': {
    why: 'Astro checks the origin of form submissions to on-demand pages. Keep this protection enabled unless the application provides equivalent safeguards against cross-site request forgery.',
    bad: 'security: { checkOrigin: false }',
    good: 'security: { checkOrigin: true }',
    docs: 'https://docs.astro.build/en/reference/configuration-reference/#securitycheckorigin'
  },
  'no-open-allowed-domains': {
    why: 'An empty host pattern accepts any forwarded hostname. Specify the trusted hostnames served by your proxy.',
    bad: 'security: { allowedDomains: [{}] }',
    good: 'security: { allowedDomains: [{ hostname: "app.example.com" }] }',
    docs: 'https://docs.astro.build/en/reference/configuration-reference/#securityalloweddomains'
  },
  'no-legacy-astro-7-markdown': {
    why: 'Astro 7 changed the default Markdown processor. To keep remark or rehype plugins, install @astrojs/markdown-remark and move the plugin options into unified().',
    bad: 'markdown: { remarkPlugins: [remarkToc] }',
    good: "import { unified } from '@astrojs/markdown-remark'\nexport default defineConfig({ markdown: { processor: unified({ remarkPlugins: [remarkToc] }) } })",
    docs: 'https://docs.astro.build/en/guides/upgrade-to/v7/'
  },
  'no-removed-astro-db': {
    why: 'Astro 7 removed Astro DB. Migrate the schema, data, and queries to a supported database client, then remove the integration from astro.config and uninstall @astrojs/db.',
    bad: '{ "dependencies": { "astro": "^7.0.0", "@astrojs/db": "^0.18.0" } }',
    good: '{ "dependencies": { "astro": "^7.0.0" } }',
    docs: 'https://docs.astro.build/en/guides/upgrade-to/v7/'
  },
  'prefer-env-schema': {
    why: 'Use an Astro schema to validate documented variables read by app code through import.meta.env or process.env. Deployment settings and configuration-only values do not need an app schema.',
    bad: 'export default defineConfig({})',
    good: 'export default defineConfig({ env: { schema: { API_KEY: envField.string({ context: "server", access: "secret" }) } } })',
    docs: 'https://docs.astro.build/en/guides/environment-variables/#type-safe-environment-variables'
  },
  'prefer-pnpm': {
    why: 'Declare the pnpm version in package.json and keep one lockfile so contributors and CI resolve dependencies consistently.',
    bad: '{ "name": "my-site" }',
    good: '{ "name": "my-site", "packageManager": "pnpm@10.34.6" }',
    docs: 'https://doctor.santi020k.com/docs/rules/prefer-pnpm'
  },
  'require-content-config': {
    why: 'Define a collection in src/content.config.ts to load your entries and validate their frontmatter.',
    bad: 'src/content/posts/hello.md without a collection config',
    good: "import { defineCollection } from 'astro:content'\nimport { glob } from 'astro/loaders'\nimport { z } from 'astro/zod'\n\nexport const collections = {\n  posts: defineCollection({\n    loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),\n    schema: z.object({ title: z.string() })\n  })\n}",
    docs: 'https://docs.astro.build/en/guides/content-collections/'
  },
  'no-client-load-overuse': {
    why: "client:load hydrates every matching component immediately at page load, sending JavaScript to the browser even for components the user may never interact with. Overuse defeats Astro's islands architecture.",
    bad: '<HeavyWidget client:load />\n<Sidebar client:load />\n<Footer client:load />',
    good: '<HeavyWidget client:idle />\n<Sidebar client:visible />\n<!-- Only truly critical UI should use client:load -->',
    docs: 'https://docs.astro.build/en/reference/directives-reference/#client-directives'
  },
  'use-astro-image': {
    why: "Raw <img> tags bypass Astro's image optimization. astro:assets generates modern formats (WebP/AVIF), compresses images, infers dimensions to prevent layout shift, and lazy-loads by default. For assets you already generate, ESLint accepts explicit optimizedPaths and optimizedHelpers options.",
    bad: '<img src="/hero.png" alt="Hero" />',
    good: '---\nimport { Image } from "astro:assets"\nimport heroImage from "../assets/hero.png"\n---\n<Image src={heroImage} alt="Hero" />',
    docs: 'https://docs.astro.build/en/guides/images/'
  },
  'require-image-dimensions': {
    why: 'Astro infers dimensions for imported images. Add width and height to images from public/. Remote images can also use inferSize to reserve space as the page loads.',
    bad: '<Image src="/hero.png" alt="Hero" />',
    good: '<Image src="/hero.png" alt="Hero" width="1200" height="630" />\n<Image src="https://cdn.example.com/hero.png" alt="Hero" inferSize />',
    docs: 'https://docs.astro.build/en/reference/modules/astro-assets/#width-and-height-required-for-images-in-public'
  },
  'no-unprocessed-script-surprises': {
    why: 'Astro processes scripts with no attributes other than src. Extra attributes can disable bundling and deduplication. Both is:inline and define:vars signal intentional inline execution.',
    bad: '<script type="module">console.log("raw")</script>',
    good: '<script>console.log("processed by Astro")</script>',
    docs: 'https://docs.astro.build/en/guides/client-side-scripts/#script-processing'
  },
  'no-missing-alt': {
    why: 'Screen readers may announce the filename when an image has no alt attribute. Describe the purpose of meaningful images and use alt="" for decorative images.',
    bad: '<img src="/logo.png" />',
    good: '<img src="/logo.png" alt="Company logo" />\n<!-- Decorative images: -->\n<img src="/divider.png" alt="" role="presentation" />',
    docs: 'https://www.w3.org/WAI/tutorials/images/'
  },
  'no-missing-lang': {
    why: 'The lang attribute on <html> identifies the main language of the page. Screen readers use it to select the appropriate pronunciation rules.',
    bad: '<html>\n  <head>...</head>\n</html>',
    good: '<html lang="en">\n  <head>...</head>\n</html>',
    docs: 'https://www.w3.org/International/questions/qa-html-language-declarations'
  },
  'require-island-fallback': {
    why: 'client:only skips SSR and server:defer renders later on demand. Fallback content gives users useful initial UI instead of an empty region.',
    bad: '<Chart client:only="react" />',
    good: '<Chart client:only="react">\n  <div slot="fallback">Loading chart...</div>\n</Chart>',
    docs: 'https://docs.astro.build/en/reference/directives-reference/#clientonly'
  },
  'no-set-html': {
    why: 'set:html injects raw HTML without escaping. If any part of that HTML comes from user input or an external API, it becomes a Cross-Site Scripting (XSS) vector. Attackers can steal session tokens, redirect users, or execute arbitrary code.',
    bad: '<div set:html={userProvidedContent} />',
    good: '<!-- Option 1: Sanitize with DOMPurify before use -->\n<div set:html={DOMPurify.sanitize(userContent)} />\n<!-- Option 2: Render as text instead -->\n<div>{userContent}</div>',
    docs: 'https://docs.astro.build/en/reference/directives-reference/#sethtml'
  },
  'no-public-secret-env': {
    why: 'Astro exposes PUBLIC_ variables to browser code. Secret-looking names such as PUBLIC_TOKEN, PUBLIC_SECRET, PUBLIC_PASSWORD, or PUBLIC_API_KEY usually indicate accidental exposure. PUBLIC_TURNSTILE_SITE_KEY is a public widget identifier.',
    bad: 'const apiKey = import.meta.env.PUBLIC_API_KEY',
    good: 'const apiKey = import.meta.env.API_KEY\nconst apiUrl = import.meta.env.PUBLIC_API_URL',
    docs: 'https://docs.astro.build/en/guides/environment-variables/'
  },
  'no-insecure-session-cookie': {
    why: 'Astro session cookies are secure, HTTP-only, and same-site by default. Explicitly disabling those protections can expose session identifiers to scripts, insecure transport, or cross-site requests.',
    bad: 'session: { cookie: { secure: false, httpOnly: false, sameSite: false } }',
    good: 'session: { cookie: { secure: true, httpOnly: true, sameSite: "lax" } }',
    docs: 'https://docs.astro.build/en/reference/configuration-reference/#sessioncookie'
  },
  'no-legacy-astro-7-experimental-flags': {
    why: 'Astro 7 stabilized or made default several experimental features. Their Astro 6 configuration keys are no longer valid under experimental.',
    bad: 'experimental: { advancedRouting: true, rustCompiler: true }',
    good: '// Use src/fetch.ts for advanced routing. The Rust compiler is always enabled.',
    docs: 'https://docs.astro.build/en/guides/upgrade-to/v7/#experimental-flags-removed'
  },
  'require-action-input-schema': {
    why: 'Astro Actions are public endpoints. An input schema validates untrusted request data before it reaches the action handler and provides typed handler input.',
    bad: 'defineAction({ handler: async (input) => save(input) })',
    good: 'defineAction({ input: z.object({ name: z.string() }), handler: async ({ name }) => save(name) })',
    docs: 'https://docs.astro.build/en/guides/actions/#define-actions'
  },
  'require-client-router-script-lifecycle': {
    why: 'ClientRouter navigation does not reload the document, so DOMContentLoaded only initializes the first page. Astro provides astro:page-load for initialization after every navigation.',
    bad: "document.addEventListener('DOMContentLoaded', initialize)",
    good: "document.addEventListener('astro:page-load', initialize)",
    docs: 'https://docs.astro.build/en/guides/view-transitions/#script-behavior-with-view-transitions'
  },
  'no-process-env': {
    why: "process.env is a Node.js-only API. In Astro, components may run in edge runtimes, Deno, or client-side contexts where process is undefined. It also bypasses Astro's type-safe env validation.",
    bad: 'const apiKey = process.env.MY_API_KEY',
    good: 'const apiKey = import.meta.env.MY_API_KEY\n// Or with the env schema in astro.config.*:  \nimport { MY_API_KEY } from "astro:env/server"',
    docs: 'https://docs.astro.build/en/guides/environment-variables/'
  },
  'prefer-class-list': {
    why: 'Use class:list for whole conditional classes. Interpolation is appropriate for a dynamic prefix or suffix within one class.',
    bad: '<div class={"btn " + (isActive ? "active " : "") + variant} />',
    good: '<div class:list={["btn", { active: isActive }, variant]} />',
    docs: 'https://docs.astro.build/en/reference/directives-reference/#classlist'
  },
  'prefer-content-collections': {
    why: 'Migrate legacy Astro.glob calls. For import.meta.glob, consider a content collection if you need validated frontmatter and typed entries. Direct globs can still be useful for raw source.',
    bad: 'const posts = await Astro.glob("../content/posts/*.md")\nconst pages = import.meta.glob("../content/pages/*.md")',
    good: 'import { getCollection } from "astro:content"\nconst posts = await getCollection("posts")',
    docs: 'https://docs.astro.build/en/guides/content-collections/'
  },
  'require-fetch-default-export': {
    why: 'Astro 7 reserves src/fetch.* for advanced routing and expects the entrypoint to default-export a Fetchable handler.',
    bad: 'export const fetchJson = async (url) => fetch(url).then(response => response.json())',
    good: 'export default { async fetch(request) { return new Response(request.url) } }',
    docs: 'https://docs.astro.build/en/guides/routing/#advanced-routing'
  },
  'require-server-adapter': {
    why: 'Server output, routes that opt out of prerendering, and server islands require an adapter to handle requests after deployment. Choose the adapter for your deployment target.',
    bad: "export default { output: 'server' }",
    good: "import node from '@astrojs/node'\nexport default { output: 'server', adapter: node({ mode: 'standalone' }) }",
    docs: 'https://docs.astro.build/en/guides/on-demand-rendering/#server-adapters'
  },
  'require-sitemap-site': {
    why: 'The sitemap integration needs an absolute HTTP or HTTPS site URL to generate links to deployed pages. Without site, the integration skips sitemap generation.',
    bad: "import sitemap from '@astrojs/sitemap'\nexport default { integrations: [sitemap()] }",
    good: "import sitemap from '@astrojs/sitemap'\nexport default { site: 'https://example.com', integrations: [sitemap()] }",
    docs: 'https://docs.astro.build/en/guides/integrations-guide/sitemap/#usage'
  }
}

export const getRuleDetails = (shortName: string): RuleDetails | undefined =>
  Object.hasOwn(RULE_DETAILS, shortName) ? RULE_DETAILS[shortName] : undefined

export const getRuleMetadata = (ruleId: string): RuleMetadata => {
  const ecosystemCategory = getAstroRuleCategory(ruleId)

  if (ecosystemCategory !== undefined) {
    return {
      ruleId,
      source: 'astro',
      category: ecosystemCategory,
      description: getAstroRuleDescription(ruleId) ?? ruleId,
      docs: getAstroRuleDocUrl(ruleId)
    }
  }

  const shortName = ruleId.replace(/^astro-doctor\//u, '')
  const template = rules[shortName]?.meta?.docs
  const project = getProjectRuleMeta(ruleId)
  const details = getRuleDetails(shortName)
  let source: RuleMetadata['source'] = project === undefined ? 'template' : 'project'

  if (template && project) source = 'both'

  return {
    ruleId,
    source,
    category: template?.category ?? project?.category ?? 'best-practices',
    description: template?.description ?? details?.why ?? shortName,
    docs: template?.url ?? details?.docs
  }
}

export const getRuleCatalog = (preset: PresetName): CatalogRule[] => {
  const severities = getPresetRules(preset)
  const ruleIds = new Set([
    ...Object.keys(rules).map(ruleName => `astro-doctor/${ruleName}`),
    ...PROJECT_RULES.map(projectRule => projectRule.ruleId),
    ...Object.keys(getAstroEcosystemRules('all'))
  ])

  return [...ruleIds].sort().map(ruleId => ({
    ...getRuleMetadata(ruleId),
    severity: severities[ruleId] ?? 'off'
  }))
}
