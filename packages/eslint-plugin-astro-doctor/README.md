<p align="center">
  <a href="../../README.md">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../../docs/assets/readme/workspace-dark.svg">
      <img src="../../docs/assets/readme/workspace-light.svg" alt="Astro Doctor — Clear diagnostics. Healthier Astro projects." width="1200" height="220">
    </picture>
  </a>
</p>

<h1 align="center">ESLint plugin</h1>

<p align="center">
  <a href="https://npmjs.com/package/@santi020k/eslint-plugin-astro-doctor"><img src="https://img.shields.io/npm/v/@santi020k/eslint-plugin-astro-doctor.svg?style=flat-square&amp;color=067354" alt="npm version"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b1826?style=flat-square" alt="License: MIT"></a>
  <a href="https://npmjs.com/package/@santi020k/eslint-plugin-astro-doctor"><img src="https://img.shields.io/npm/dt/@santi020k/eslint-plugin-astro-doctor.svg?style=flat-square&amp;colorA=1b1826&amp;colorB=1b1826" alt="npm downloads"></a>
</p>

<p align="center">
  <a href="https://github.com/santi020k/astro-doctor/blob/main/README.md">Project overview</a> ·
  <a href="https://github.com/santi020k/astro-doctor/blob/main/packages/eslint-plugin-astro-doctor/package.json">Package manifest</a> ·
  <a href="https://github.com/santi020k/astro-doctor/blob/main/packages/eslint-plugin-astro-doctor/CHANGELOG.md">Changelog</a> ·
  <a href="#resources">Resources</a>
</p>

**On this page:** [Install](#install) · [Usage](#usage) · [Astro Doctor rules](#astro-doctor-rules) · [See Also](#see-also) · [License](#license) · [Resources](#resources)

> ESLint plugin for Astro Doctor — Astro-specific rules for performance, accessibility, security, and best practices.

## Install

```bash
pnpm add -D eslint@^10 @santi020k/eslint-plugin-astro-doctor
```

## Usage

### Presets

```js
// eslint.config.js
import astroDoctorPlugin from '@santi020k/eslint-plugin-astro-doctor'

export default [astroDoctorPlugin.configs.recommended]
```

Choose one preset. Each applies to `**/*.astro` and includes the Astro and TypeScript parsers.

- `recommended` enables the 22 Astro Doctor rules plus the official Astro recommended rules.
- `strict` promotes Astro Doctor warnings to errors and adds selected official Astro rules.
- `all` enables available non-deprecated official Astro rules, including stylistic rules.

Overlapping checks are automatically disabled so a problem is reported once. The `all` preset
enables 38 ESLint checks on its own. Install `eslint-plugin-jsx-a11y` or `eslint-plugin-jsx-a11y-x`
alongside the plugin for up to 72. The built-in alt text and page language rules stay active
when the corresponding upstream rules are unavailable.

### Customize a preset

Place your overrides after the preset. Use the same file glob so ESLint can find the plugin.
By default, `no-client-load-overuse` allows one immediate hydration per file. Set `max` to zero
in ESLint to flag every `client:load` on a framework component.

```js
// eslint.config.js
import astroDoctorPlugin from '@santi020k/eslint-plugin-astro-doctor'

export default [
  astroDoctorPlugin.configs.recommended,
  {
    files: ['**/*.astro'],
    rules: {
      'astro-doctor/no-client-load-overuse': ['error', { max: 0 }],
      'astro-doctor/use-astro-image': ['warn', { optimizedPaths: ['/generated/'] }]
    }
  }
]
```

### Manual config

If you already configure official Astro rules separately, reuse the preset's parser setup
and select just the Astro Doctor rules with `RECOMMENDED_RULES`.

```js
import astroDoctorPlugin, { RECOMMENDED_RULES } from '@santi020k/eslint-plugin-astro-doctor'

export default [
  {
    ...astroDoctorPlugin.configs.recommended,
    rules: RECOMMENDED_RULES
  }
]
```

### With Pawl

If your project uses [Pawl](https://pawl.santi020k.com), switch on its `astro-doctor` pack. It installs this plugin
and applies the `recommended` config to `.astro` files.

```bash
pnpm dlx @santi020k/pawl add astro-doctor
```

## Astro Doctor rules

| Rule                                | Category       | Default  |
| ----------------------------------- | -------------- | -------- |
| `no-client-load-overuse`            | performance    | ⚠️ warn  |
| `no-hydration-in-loop`              | performance    | ⚠️ warn  |
| `no-fetch-waterfall`                | performance    | ⚠️ warn  |
| `no-collection-refetch`             | performance    | ⚠️ warn  |
| `use-astro-image`                   | performance    | ⚠️ warn  |
| `require-image-dimensions`          | performance    | ⚠️ warn  |
| `no-conflicting-image-priority`     | performance    | ⚠️ warn  |
| `no-blocking-script`                | performance    | ⚠️ warn  |
| `no-unprocessed-script-surprises`   | performance    | ⚠️ warn  |
| `no-missing-alt`                    | accessibility  | ❌ error |
| `no-missing-lang`                   | accessibility  | ❌ error |
| `require-island-fallback`           | accessibility  | ⚠️ warn  |
| `no-public-secret-env`              | security       | ⚠️ warn  |
| `no-set-html`                       | security       | ⚠️ warn  |
| `no-astro-component-hydration`      | best-practices | ⚠️ warn  |
| `no-non-serializable-island-props`  | best-practices | ⚠️ warn  |
| `no-prerender-mismatch`             | best-practices | ⚠️ warn  |
| `no-browser-globals-in-frontmatter` | best-practices | ⚠️ warn  |
| `no-duplicate-navigation-listeners` | best-practices | ⚠️ warn  |
| `prefer-class-list`                 | best-practices | ⚠️ warn  |
| `no-process-env`                    | best-practices | ⚠️ warn  |
| `prefer-content-collections`        | best-practices | ⚠️ warn  |

## Template checks

Template rules follow markup inside conditionals, fragments, arrays and `map()` callbacks.

### Prepared images

`use-astro-image` accepts SVGs when every possible source is an SVG and both dimensions
resolve to positive integers. This includes conditional `.svg?url` imports, constants,
and simple calculations on a fixed set of sizes. A size map must cover every member of
a locally declared prop union. The rule cannot inspect imported type declarations.
It also accepts nonempty static `sizes` with a `srcset` containing at least two distinct
widths or a generated `srcSet.attribute`. Alt text checks still apply.

Use the same image options in ESLint or in `doctor.config.ts`, including per-file overrides.
To check dimensioned SVGs and responsive images too, use the following rule setting.

```js
const rules = {
  'astro-doctor/use-astro-image': ['warn', { allowDimensionedSvg: false, allowResponsive: false }]
}
```

For images prepared by your own pipeline, list only the files, directories or helper imports
that guarantee optimized output. Both lists default to empty.

```js
const rules = {
  'astro-doctor/use-astro-image': [
    'warn',
    {
      optimizedPaths: ['/generated/hero.webp', '/component-previews/'],
      optimizedHelpers: [{ from: '../lib/images', name: 'thumbnailHref' }]
    }
  ]
}
```

- `optimizedPaths` matches a static public path exactly. A trailing slash matches files
  under that directory. Remote URLs, dynamic paths, globs and the root directory are excluded.
- `optimizedHelpers` matches a direct call to the named export from the specified module.
  An import alias works. A local function with the same name still triggers the check.

### Scripts and navigation

`no-blocking-script` warns when a classic external script blocks parsing. It withholds
the `defer` suggestion when an earlier deferred script or a later synchronous script could
run before the library, including inline code supplied by `set:html`. A false value for
`defer` or `async` leaves the script blocking. Check dependencies across components before
deferring a library. `no-unprocessed-script-surprises` accepts `define:vars` as an explicit choice to
run inline and still checks unrelated attributes.

`no-duplicate-navigation-listeners` recognizes `signal` and `once: true` options in an
object literal or a local `const` passed to a listener. It also recognizes a script-level
flag checked and set before registration. A flag declared inside the navigation callback
resets on every visit. For explicit cleanup, remove the listener after registration with the
same target, event, handler and capture setting.

### Class names, content and environment variables

- `prefer-class-list` suggests `class:list` for complete classes and conditional groups.
  A dynamic suffix such as `btn btn-${variant}` can stay in a template string.
- `prefer-content-collections` checks `.md`, `.mdx` and `.mdoc` globs, including
  `*.{md,mdx}`. Astro 6 removed `Astro.glob()`. With `import.meta.glob()`, collections
  are optional. Direct imports can be useful for `rawContent()` or `compiledContent()`.
- `no-public-secret-env` accepts `PUBLIC_TURNSTILE_SITE_KEY` for the browser widget and
  still warns about public secret keys and API keys. The CLI also checks `.env.example`.
  Its separate `prefer-env-schema` audit reports each documented variable that the app reads
  through `import.meta.env` or `process.env` under `srcDir` and that the schema omits.

## See Also

- [Full documentation](https://github.com/santi020k/astro-doctor)
- [`@santi020k/astro-doctor`](https://npmjs.com/package/@santi020k/astro-doctor) — the CLI
- Inspired by [react-doctor](https://github.com/millionco/react-doctor) by Million Software, Inc

## License

MIT — [santi020k](https://santi020k.com)

## Resources

[Project overview](https://github.com/santi020k/astro-doctor/blob/main/README.md) · [License](https://github.com/santi020k/astro-doctor/blob/main/LICENSE)
