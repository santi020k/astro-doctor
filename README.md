<p align="center">
  <a href="README.md">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/hero-dark.svg">
      <img src="docs/assets/readme/hero-light.svg" alt="Astro Doctor — Clear diagnostics. Healthier Astro projects." width="1200" height="360">
    </picture>
  </a>
</p>

<h1 align="center">Astro Doctor</h1>

<p align="center">Deterministic diagnostics for healthier Astro projects.</p>

<p align="center">
  <a href="https://npmjs.com/package/@santi020k/astro-doctor"><img src="https://img.shields.io/npm/v/@santi020k/astro-doctor.svg?style=flat-square&amp;color=067354" alt="npm version"></a>
  <a href="https://github.com/santi020k/astro-doctor/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/@santi020k/astro-doctor.svg?style=flat-square&amp;colorA=1b1826&amp;colorB=1b1826" alt="license"></a>
  <a href="https://npmjs.com/package/@santi020k/astro-doctor"><img src="https://img.shields.io/npm/dt/@santi020k/astro-doctor.svg?style=flat-square&amp;colorA=1b1826&amp;colorB=1b1826" alt="npm downloads"></a>
  <a href="https://github.com/santi020k/astro-doctor/actions/workflows/ci.yml"><img src="https://github.com/santi020k/astro-doctor/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/santi020k/astro-doctor/actions/workflows/codeql.yml"><img src="https://github.com/santi020k/astro-doctor/actions/workflows/codeql.yml/badge.svg" alt="CodeQL"></a>
</p>

> Your agent writes bad Astro. This catches it.

Astro Doctor deterministically scans your Astro codebase and catches issues across **performance**, **accessibility**, **security**, and **best practices** — before they reach production. It scores your project health (0–100), teaches your coding agent Astro patterns, and reports new issues directly on PRs.

Works as a **CLI**, an **ESLint plugin**, and a **GitHub Action**.

---

<p align="center">
  <a href="https://doctor.santi020k.com">Documentation</a>
  ·
  <a href="#install">Install</a>
  ·
  <a href="#cli-reference">CLI</a>
  ·
  <a href="#rules">Rules</a>
</p>

**Explore:** [Install](#install) · [Rules](#rules) · [Health Score](#health-score) · [CLI Reference](#cli-reference) · [Configuration](#configuration) · [Development](#development)

## Install

Upgrading from v1? See the [v2 checklist](https://doctor.santi020k.com/docs/installation#upgrade-v2).
Use `santi020k/astro-doctor@v2` in CI and correct unknown rule IDs, including disabled rules.
Scans that print JSON now honor severity and score limits. For a report that allows findings,
use `astro-doctor --json --fail-on off --threshold 0`. Operational errors still fail.

### 1. Quick scan (no install needed)

```bash
pnpm dlx @santi020k/astro-doctor@latest
```

Example from a 14-file project with two immediate hydrations in a single component and an image missing its alt text.

```text
src/components/Dashboard.astro
  3:10      warning  This file uses client:load 2 times (max: 1). Move non-critical components to client:idle or client:visible to reduce Time to Interactive.  (no-client-load-overuse)

src/pages/blog.astro
  12:5      error    Image elements must have an alt attribute. Provide a descriptive text for meaningful images, or alt="" for decorative ones.  (no-missing-alt)

✖ 2 problems (1 error, 1 warning) across 14 files
Astro Doctor Score: 89/100 (B) 🟢
  perf: 99/100  a11y: 89/100  sec: 100/100  practices: 100/100
```

### 2. Install the ESLint plugin

For inline editor diagnostics in an ESLint 10 project, install the plugin and add the recommended preset to your flat config.

```bash
pnpm add -D @santi020k/eslint-plugin-astro-doctor
```

```js
// eslint.config.js
import astroDoctorPlugin from '@santi020k/eslint-plugin-astro-doctor'

export default [astroDoctorPlugin.configs.recommended]
```

### 3. Install agent skills

Once you have a scan, install skills so your coding agent learns from the findings:

```bash
pnpm dlx @santi020k/astro-doctor@latest install
```

This copies the packaged guide to `skills/astro-doctor.md`. Reference it from your agent instructions. Add `--agent-hooks` to also install native Claude Code and Cursor paths.

### 4. Run in CI (GitHub Actions)

On pull requests, Astro Doctor compares the branch against its base and reports only issues **introduced by your change** — not pre-existing findings in touched files — then posts a sticky summary comment that updates in-place.

```yaml
name: Astro Doctor

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: astro-doctor-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

jobs:
  astro-doctor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0 # required for diff mode
      - uses: santi020k/astro-doctor@v2
```

To pin the Action to a specific release, replace `<sha>` with that v2 release’s full commit SHA.

```yaml
- uses: santi020k/astro-doctor@<sha>
```

---

## Rules

Astro Doctor combines 22 template rules, 15 project audits, and 54 rules from
`eslint-plugin-astro`. The catalog has **90 distinct rule IDs** because
`no-public-secret-env` checks both templates and `.env.example`. The `all` preset enables 51 checks on its own and up to 85 with `eslint-plugin-jsx-a11y`
or `eslint-plugin-jsx-a11y-x` installed alongside Astro Doctor. Without either provider,
the CLI prints one advisory and keeps its own alt text and page language checks active.

The secret check recognizes the exact public widget key `PUBLIC_TURNSTILE_SITE_KEY`.
The image rule supports prepared asset exceptions in Doctor and ESLint configs through
[`optimizedPaths` and `optimizedHelpers`](packages/eslint-plugin-astro-doctor/README.md).

Run `astro-doctor rules` to see the full catalog with recommended severities.
Use `astro-doctor rules list --preset strict --json` to see only the rules enabled by a
preset. Add `--category performance` to narrow the list, or repeat `--category` to include
several categories. For project overrides, run `astro-doctor explain-config <file>`.

| Preset        | Enabled | Coverage                                                                     |
| ------------- | ------: | ---------------------------------------------------------------------------- |
| `recommended` |      42 | Recommended template rules, project audits, and official Astro checks        |
| `strict`      |      47 | Adds more project and upstream checks and treats all enabled rules as errors |
| `all`         |   51–85 | Includes available official Astro rules, including stylistic rules           |
| `ci`          |      42 | Recommended coverage with a warning gate and minimum score of 90             |

### Performance

| Rule                              | Severity   | Description                                                          |
| --------------------------------- | ---------- | -------------------------------------------------------------------- |
| `no-client-load-overuse`          | ⚠️ warning | Prefer `client:idle` or `client:visible` over `client:load`          |
| `no-hydration-in-loop`            | ⚠️ warning | Review islands inside `map()` and `flatMap()` callbacks              |
| `no-fetch-waterfall`              | ⚠️ warning | Start independent frontmatter requests together when safe            |
| `no-collection-refetch`           | ⚠️ warning | Reuse content collection results and pass entries via route props    |
| `use-astro-image`                 | ⚠️ warning | Prefer `astro:assets` for images that need optimization              |
| `require-image-dimensions`        | ⚠️ warning | Add dimensions for public and remote Astro image components          |
| `no-conflicting-image-priority`   | ⚠️ warning | Avoid combining lazy loading with high fetch priority on images      |
| `no-blocking-script`              | ⚠️ warning | Avoid blocking scripts and preserve execution order for dependencies |
| `no-unprocessed-script-surprises` | ⚠️ warning | Warn when script attributes opt out of Astro processing              |

### Accessibility

| Rule                      | Severity   | Description                                                       |
| ------------------------- | ---------- | ----------------------------------------------------------------- |
| `no-missing-alt`          | ❌ error   | All image elements must have an `alt` attribute                   |
| `no-missing-lang`         | ❌ error   | The `<html>` element must have a `lang` attribute                 |
| `require-island-fallback` | ⚠️ warning | Add fallback content for `client:only` and `server:defer` islands |

### Security

| Rule                   | Severity   | Description                                                |
| ---------------------- | ---------- | ---------------------------------------------------------- |
| `no-set-html`          | ⚠️ warning | `set:html` is a potential XSS vector — sanitize before use |
| `no-public-secret-env` | ⚠️ warning | Avoid `PUBLIC_` env names that look like secrets           |

### Best Practices

| Rule                                | Severity   | Description                                                                                  |
| ----------------------------------- | ---------- | -------------------------------------------------------------------------------------------- |
| `no-astro-component-hydration`      | ⚠️ warning | Move client directives from imported `.astro` components to interactive framework components |
| `no-non-serializable-island-props`  | ⚠️ warning | Pass data to hydrated islands and define callbacks on the client                             |
| `no-prerender-mismatch`             | ⚠️ warning | Avoid exporting `getStaticPaths()` together with `prerender = false`                         |
| `no-browser-globals-in-frontmatter` | ⚠️ warning | Move unguarded browser APIs from frontmatter to client scripts                               |
| `no-duplicate-navigation-listeners` | ⚠️ warning | Avoid accumulating window and document listeners during Astro navigation                     |
| `prefer-class-list`                 | ⚠️ warning | Use `class:list` for conditional classes while keeping dynamic token fragments               |
| `no-process-env`                    | ⚠️ warning | Use `import.meta.env` instead of `process.env` in Astro files                                |
| `prefer-content-collections`        | ⚠️ warning | Migrate `Astro.glob()` and consider collections for Markdown matched by `import.meta.glob()` |

### Project Audits

The CLI also checks project files such as `astro.config.*`, `package.json`, `.env.example`, `src/actions/`, `src/content/`, and Astro components.

| Check                                    | Severity   | Description                                                                 |
| ---------------------------------------- | ---------- | --------------------------------------------------------------------------- |
| `no-disabled-origin-check`               | ⚠️ warning | Keep Astro's CSRF origin check enabled                                      |
| `no-insecure-session-cookie`             | ⚠️ warning | Keep secure, HTTP-only, same-site session cookie protections enabled        |
| `no-open-allowed-domains`                | ⚠️ warning | Avoid `security.allowedDomains: [{}]`                                       |
| `no-legacy-astro-7-experimental-flags`   | ⚠️ warning | Migrate removed Astro 7 experimental flags                                  |
| `no-legacy-astro-7-markdown`             | ⚠️ warning | Move legacy Markdown plugin options to the unified processor in Astro 7     |
| `no-public-secret-env`                   | ⚠️ warning | Check for secret-like `PUBLIC_` variable names in `.env.example`            |
| `no-removed-astro-db`                    | ⚠️ warning | Flag projects that still depend on `@astrojs/db` after upgrading to Astro 7 |
| `prefer-env-schema`                      | ⚠️ warning | Define an Astro env schema for documented variables read by app code        |
| `prefer-pnpm`                            | opt-in     | Use pnpm consistently and avoid npm, Yarn, and Bun lockfiles                |
| `require-action-input-schema`            | ⚠️ warning | Validate untrusted Astro Action input before handlers run                   |
| `require-client-router-script-lifecycle` | strict     | Initialize scripts on `astro:page-load` when using ClientRouter             |
| `require-content-config`                 | ⚠️ warning | Add a config for collection entries in `src/content/`                       |
| `require-fetch-default-export`           | ⚠️ warning | Ensure Astro 7 advanced-routing entrypoints have a default export           |
| `require-server-adapter`                 | strict     | Configure an adapter for on-demand routes and server islands                |
| `require-sitemap-site`                   | ⚠️ warning | Set an absolute HTTP(S) site URL when using `@astrojs/sitemap`              |

---

## Health Score

Every scan produces a score from **0 to 100** with a letter grade (S–F).

Each file is scored independently: errors cost 25 points and warnings cost 10 points (clamped to 0–100 per file). The per-file scores are then averaged, so a single heavily-broken file doesn't drag down the score of an otherwise-clean project.

Projects with unresolved errors cannot score above 89, and projects with unresolved security errors cannot score above 74. Multi-project scans use the lowest project score as the aggregate so a healthy package cannot hide an unhealthy one.

| Grade | Score | Meaning                                                     |
| ----- | ----- | ----------------------------------------------------------- |
| S 🌟  | 100   | Zero diagnostics — no issues found anywhere in the codebase |
| A ✅  | 90–99 | Excellent                                                   |
| B 🟢  | 75–89 | Good                                                        |
| C 🟡  | 60–74 | Fair                                                        |
| D 🟠  | 40–59 | Needs attention                                             |
| F 🔴  | 0–39  | Critical                                                    |

Use `--no-score` to hide the score from output.

---

## CLI Reference

```bash
# Scan the current directory
pnpm dlx @santi020k/astro-doctor@latest

# Scan a workspace app from its project root
pnpm dlx @santi020k/astro-doctor@latest --dir apps/site

# Scaffold config, ESLint setup, and GitHub Action
pnpm dlx @santi020k/astro-doctor@latest init

# Output a JSON report (to stdout)
pnpm dlx @santi020k/astro-doctor@latest --json

# Output a JSON report to a file
pnpm dlx @santi020k/astro-doctor@latest --json ./report.json

# Output SARIF for GitHub Code Scanning or other SARIF consumers
pnpm dlx @santi020k/astro-doctor@latest --format sarif > astro-doctor.sarif

# Apply safe automatic fixes where supported
pnpm dlx @santi020k/astro-doctor@latest --fix

# Cache lint results by file content
pnpm dlx @santi020k/astro-doctor@latest --cache

# Adopt Astro Doctor without failing on existing findings
pnpm dlx @santi020k/astro-doctor@latest baseline create
pnpm dlx @santi020k/astro-doctor@latest --baseline .astro-doctor-baseline.json

# Report only diagnostics introduced since main
pnpm dlx @santi020k/astro-doctor@latest --scope changed --base main

# Fail on warnings too (default: only errors)
pnpm dlx @santi020k/astro-doctor@latest --fail-on warning

# Use the CI preset (fail on warnings, score threshold 90)
pnpm dlx @santi020k/astro-doctor@latest --preset ci

# Check installed versions across workspace apps without running project code
pnpm dlx @santi020k/astro-doctor@latest env
pnpm dlx @santi020k/astro-doctor@latest env --dir apps/site --json

# List enabled checks or look up a rule
pnpm dlx @santi020k/astro-doctor@latest rules list --preset recommended --json
pnpm dlx @santi020k/astro-doctor@latest rules explain no-legacy-astro-7-markdown

# Run all available non-deprecated official Astro rules
pnpm dlx @santi020k/astro-doctor@latest --preset all

# Hide the health score
pnpm dlx @santi020k/astro-doctor@latest --no-score

# Install agent skills
pnpm dlx @santi020k/astro-doctor@latest install

# Experimental language server (LSP)
pnpm dlx @santi020k/astro-doctor@latest experimental-lsp --stdio

# Show help
pnpm dlx @santi020k/astro-doctor@latest --help
```

### Optional analyses

Use `--json` for full details or `--format github` for workflow annotations.
These reports are separate from the health score. See the [Quality integration](docs/quality.md)
and [example configuration](examples/quality.yml) for CI.

| Command                                      | What it reports                                                                          |
| -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `astro-doctor repos --dir ..`                | Astro apps in sibling Git repositories, tooling versions, CI checks and build output     |
| `astro-doctor audit`                         | Combined link, SEO and island checks from one build                                      |
| `astro-doctor islands`                       | Client islands, hydration directives, and uncompressed local JavaScript by built page    |
| `astro-doctor links`                         | Missing pages, anchors, duplicate IDs, assets, broken redirects, and redirect loops      |
| `astro-doctor seo`                           | Titles, descriptions, canonical links, Open Graph, draft pages, sitemaps, and robots.txt |
| `astro-doctor runtime http://localhost:4321` | Browser timings, layout shift, long tasks, script requests, and observed hydration       |
| `astro-doctor dead-code`                     | Components, layouts, and assets that appear unreachable from entry points                |
| `astro-doctor duplicates`                    | Repeated Astro markup with locations for each occurrence                                 |

`repos` lists workspace apps, component libraries and standalone Astro projects. It respects
explicit workspace exclusions. Use `--scan` for recommended app checks or
`astro-doctor repos --dir .. --scan --include-libraries` to check library templates too.
Libraries need no site build. JSON reports `scan.scope` as `project` for apps and
`templates` for libraries. An invalid static `site` URL produces an `invalid-site` error
against the Astro config and the app’s source findings remain visible.

The report groups repeated findings by rule and directory. JSON preserves every location
and marks matches from literal Doctor rules and file overrides with `configuredOff` and the
config path. These annotations leave counts, scores and exit status unchanged. Dynamic
configuration is skipped. Run a regular scan in the app to apply its settings.

Run `astro-doctor audit --max-eager 2 --max-js-kb 150 --json` after `astro build`.
The report combines issues and per-page island measurements. Adjust budgets for your app.
The estimate includes deferred islands and static imports, excluding remote scripts and dynamic imports.

`audit`, `links`, `seo` and `islands` share static Astro build settings and detect split server
output. Override computed settings with `--base /blog/` and `--out-dir dist/client`. Set
`--site https://example.org` for local checks of absolute URLs. Repeat `--exclude "admin/**"`
to skip matching output files or routes.

- `links` follows HTML redirects and Cloudflare Pages `_redirects`, including internal rewrites.
  The console groups repeated targets and can suggest a likely `--base`. Verify the prefix
  and rerun to resolve the findings.
- `seo --require-sitemap-coverage --require-json-ld` compares local canonical URLs with the
  sitemap in both directions and checks JSON-LD against the canonical. Repeat
  `--sitemap-origin https://docs.example.org` to count and skip intentional remote entries.
- `audit` accepts both sets of flags. The four build commands and `repos` run offline by default and exit 1 on errors.
  Set `--fail-on warning` to include warnings or `--fail-on off` to report only.
  On trusted builds, `links --external` and `audit --external` can request public HTTP(S)
  URLs including query strings. External failures produce warnings.

For a running app, `runtime` opens one page in a fresh browser. It needs Chrome or Playwright
Chromium. If needed, install Chromium with `pnpm dlx playwright-core@1.64.0 install chromium`.
Pass `--trace trace.json` for a Chrome DevTools trace. Traces can contain private page data.

Review unused files before removing anything. Dynamic references and external consumers
can keep a file in use. Both source commands accept repeated `--ignore` globs.

### Baseline upgrades

Version 2 baselines match by relative path, rule, severity, diagnostic reason and occurrence
count. Editing a message or moving a line keeps the match. Version 1 files still work.
Run `astro-doctor baseline prune` with the original settings to migrate matching entries
and remove resolved findings. Review the diff before committing the upgraded file.

### Environment checks

Run `astro-doctor env` after installing dependencies. It checks Node.js against the
project and Astro requirements, compares installed Astro with the project’s declared
version, and checks direct dependencies’ Astro peer ranges. It reads local manifests
and pnpm catalogs. Missing Astro or a version mismatch exits with code 1. Skipped
checks appear in the report and leave the exit code unchanged. Environment checks
are independent of linting and the health score.

---

## Configuration

When workspace projects overlap, the deepest selected project owns each file. Root defaults
still apply. Use `astro-doctor --require-files` in CI to fail full scans that find no Astro
templates, including sparse checkouts. Empty changed-file scans still pass.

Astro Doctor rejects unknown `astro-doctor/` and `astro/` rule IDs in configuration,
including disabled rules and file overrides. It suggests a close match when available.

Create a `doctor.config.ts` (or `.js`, `.mjs`, `.cjs`, `.json`, `.jsonc`) in your project root:

```ts
// doctor.config.ts
import type { AstroDoctorConfig } from '@santi020k/astro-doctor'

export default {
  preset: 'recommended',
  rules: {
    'astro-doctor/no-client-load-overuse': 'error',
    'astro-doctor/use-astro-image': [
      'warn',
      {
        optimizedPaths: ['/generated/'],
        optimizedHelpers: [{ from: '../lib/images', name: 'thumbnailHref' }]
      }
    ]
  },
  overrides: [
    {
      files: ['src/legacy/**'],
      rules: {
        'astro-doctor/no-client-load-overuse': 'warn'
      }
    }
  ],
  ignore: ['src/vendor/**'],
  failOn: 'error',
  threshold: 80
} satisfies AstroDoctorConfig
```

The rule allows one `client:load` per file. Additional uses trigger an error, or a warning
in `src/legacy/`. The scan skips vendor templates, fails on errors and requires a score of 80.
The `ci` preset below fails on warnings and requires 90 by default.

```json
{
  "$schema": "https://doctor.santi020k.com/schema/config.json",
  "preset": "ci",
  "rules": {
    "astro-doctor/no-client-load-overuse": "error"
  }
}
```

---

## GitHub Action Reference

```yaml
- uses: santi020k/astro-doctor@v2
  with:
    working-directory: "." # directory to scan
    fail-on: "error" # error | warning | off
    min-score: "0" # minimum passing health score (0–100)
    require-files: "false" # fail full scans with zero .astro files when enabled
    comment: "true" # post sticky PR summary comment
    diff-only: "true" # on PRs, report only newly introduced diagnostics
    json-report: "" # path to write JSON report (optional)
    sarif-report: "" # path to write SARIF 2.1.0 (optional)
    upload-sarif: "false" # upload to GitHub Code Scanning
```

Set `security-events: write` in the workflow permissions when `upload-sarif` is enabled.
PR comments are skipped automatically for fork and Dependabot pull requests because GitHub gives
those workflows a read-only token. Scanning and failure gates still run.

**Outputs:**

| Output        | Description             |
| ------------- | ----------------------- |
| `total`       | Total diagnostics found |
| `errors`      | Error-severity count    |
| `warnings`    | Warning-severity count  |
| `score`       | Health score 0–100      |
| `score-label` | Letter grade (S, A–F)   |

---

## Editor Integrations

### VS Code & Cursor

Astro Doctor has an official extension for VS Code and Cursor. It provides:

- **Live Diagnostics:** Real-time linting as you type.
- **Quick Fixes:** Apply safe rule fixes where supported and offer effective line suppression actions in JavaScript frontmatter.
- **Health Sidebar:** A visual health report with a score ring and category breakdown inside the VS Code Sidebar.
- **Hover Info:** Detailed explanations when hovering over issues.

![Astro Doctor VS Code Extension](./packages/vscode-astro-doctor/resources/vscode-extension-screenshot.png)

Commands available in the Command Palette:

- `Astro Doctor: Scan Workspace`
- `Astro Doctor: Scan Current File`
- `Astro Doctor: Apply All Safe Fixes in File`
- `Astro Doctor: Restart Server`
- `Astro Doctor: Show Output`
- `Astro Doctor: Open Documentation`

### Other Editors (Experimental LSP)

Any LSP-capable editor (like Zed or Neovim) can run the language server directly over stdio:

```bash
astro-doctor experimental-lsp --stdio
```

> The LSP is experimental — its protocol may change between releases.

---

## Agent Skills

The repository includes three additional skills for manual use and contribution:

| Skill             | Location                            | Description                                   |
| ----------------- | ----------------------------------- | --------------------------------------------- |
| Astro Rules       | `.agents/skills/astro-rules/`       | Template rule examples and migration guidance |
| Astro Performance | `.agents/skills/astro-performance/` | Islands architecture patterns                 |
| Add Rule          | `.agents/skills/add-rule/`          | How to add a new rule to astro-doctor         |

Install the packaged Astro Doctor guide into `skills/astro-doctor.md`:

```bash
pnpm dlx @santi020k/astro-doctor@latest install
```

Use `--agent-hooks` to additionally write `.claude/skills/astro-doctor.md` and
`.cursor/rules/astro-doctor.mdc`. The installer does not copy the repository-only skill folders.

---

## Packages

| Package                                                                          | Description                  |
| -------------------------------------------------------------------------------- | ---------------------------- |
| [`@santi020k/astro-doctor`](./packages/astro-doctor)                             | CLI tool + public API        |
| [`@santi020k/eslint-plugin-astro-doctor`](./packages/eslint-plugin-astro-doctor) | ESLint plugin with all rules |

---

## Development

See [Quality v2 pipeline rollout](docs/quality-v2-rollout.md) for affected validation,
parallel checks, cache boundaries and release qualification.

```bash
pnpm install    # Install dependencies
pnpm run build  # Build all packages
pnpm run test   # Run tests (TDD: tests were written before implementations)
pnpm run lint   # Run ESLint + CSpell + Knip
pnpm run ok     # Full check: build + test + lint + typecheck
```

---

## Credits & Inspiration

Astro Doctor was inspired by **[react-doctor](https://github.com/millionco/react-doctor)** by [Million Software, Inc](https://million.dev).

react-doctor is a fantastic tool that deterministically scans React codebases for performance, security, and accessibility issues. It introduced the diagnostic CLI for framework-specific anti-patterns, the PR diff mode that reports only new issues, the sticky summary comment, the JSON report format, the health score, and the installable agent skill format.

Astro Doctor brings the same philosophy to [Astro](https://astro.build). If you work with React, go check out [react-doctor](https://github.com/millionco/react-doctor) — it's excellent.

Linting and formatting powered by [Pawl](https://pawl.santi020k.com) with [`@santi020k/pawl-policy`](https://www.npmjs.com/package/@santi020k/pawl-policy).

---

## Find your next step

| Resource                                                                                 | Use it for                                              |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| [`@santi020k/astro-doctor`](packages/astro-doctor/README.md)                             | Focused installation and usage reference.               |
| [`@santi020k/eslint-plugin-astro-doctor`](packages/eslint-plugin-astro-doctor/README.md) | Focused installation and usage reference.               |
| [Security policy](SECURITY.md)                                                           | Private vulnerability reporting and support boundaries. |

## License

MIT — [santi020k](https://santi020k.com)

For confidential vulnerability reports, see [SECURITY.md](SECURITY.md).

For pull-request selection, full-validation safeguards, and measured timings, see
[affected CI validation](docs/affected-ci.md).
