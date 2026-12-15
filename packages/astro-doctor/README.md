<p align="center">
  <a href="../../README.md">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../../docs/assets/readme/workspace-dark.svg">
      <img src="../../docs/assets/readme/workspace-light.svg" alt="Astro Doctor — Clear diagnostics. Healthier Astro projects." width="1200" height="220">
    </picture>
  </a>
</p>

<h1 align="center">Diagnostic CLI</h1>

<p align="center">
  <a href="https://npmjs.com/package/@santi020k/astro-doctor"><img src="https://img.shields.io/npm/v/@santi020k/astro-doctor.svg?style=flat-square&amp;color=067354" alt="npm version"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b1826?style=flat-square" alt="License: MIT"></a>
  <a href="https://npmjs.com/package/@santi020k/astro-doctor"><img src="https://img.shields.io/npm/dt/@santi020k/astro-doctor.svg?style=flat-square&amp;colorA=1b1826&amp;colorB=1b1826" alt="npm downloads"></a>
</p>

<p align="center">
  <a href="https://github.com/santi020k/astro-doctor/blob/main/README.md">Project overview</a> ·
  <a href="https://github.com/santi020k/astro-doctor/blob/main/packages/astro-doctor/package.json">Package manifest</a> ·
  <a href="https://github.com/santi020k/astro-doctor/blob/main/packages/astro-doctor/CHANGELOG.md">Changelog</a> ·
  <a href="#resources">Resources</a>
</p>

**On this page:** [Quick Start](#quick-start) · [Programmatic API](#programmatic-api) · [GitHub Actions](#github-actions) · [See Also](#see-also) · [License](#license) · [Resources](#resources)

> Your agent writes bad Astro. This catches it.

The CLI for Astro Doctor — scans your Astro project and reports issues across performance, accessibility, security, and best practices.

The CLI combines 22 template rules, 15 project audits, and 54 official Astro ESLint rules.
The `all` preset enables 51 checks on its own and up to 85 with `eslint-plugin-jsx-a11y`
or `eslint-plugin-jsx-a11y-x` installed alongside Astro Doctor. Without either provider,
the CLI prints one advisory and keeps its own alt text and page language checks active.
The recommended preset checks the site URL
when you use `@astrojs/sitemap`. The `strict` and `all` presets also check whether your
project needs a server adapter.

## Quick Start

See the [v2 upgrade checklist](https://doctor.santi020k.com/docs/installation#upgrade-v2) for changes to rule IDs,
GitHub Actions and baselines. JSON output now honors severity and score limits.
Use `astro-doctor --json --fail-on off --threshold 0` to collect findings without failing on those limits.

```bash
# One-time scan (no install)
pnpm dlx @santi020k/astro-doctor@latest

# Scan a workspace app from its project root
pnpm dlx @santi020k/astro-doctor@latest --dir apps/site

# Scaffold config, ESLint setup, and GitHub Action
pnpm dlx @santi020k/astro-doctor@latest init

# Check Node.js, installed Astro and integration compatibility offline
pnpm dlx @santi020k/astro-doctor@latest env --json

# Inspect built-in rules and their severity before running a scan
pnpm dlx @santi020k/astro-doctor@latest rules list --preset strict --category performance --json
pnpm dlx @santi020k/astro-doctor@latest rules explain no-astro-component-hydration

# Enable available non-deprecated official Astro rules
pnpm dlx @santi020k/astro-doctor@latest --preset all

# Install the agent skill after scanning
pnpm dlx @santi020k/astro-doctor@latest install

# Cache repeated scans
pnpm dlx @santi020k/astro-doctor@latest --cache

# Emit SARIF for code-scanning tools
pnpm dlx @santi020k/astro-doctor@latest --format sarif > astro-doctor.sarif

# Record existing findings and report only new ones
pnpm dlx @santi020k/astro-doctor@latest baseline create
pnpm dlx @santi020k/astro-doctor@latest --baseline .astro-doctor-baseline.json
```

## Optional analyses

```bash
# Inspect apps and CI adoption in sibling Git repositories
astro-doctor repos --dir .. --json

# Combine links, SEO and island budgets in one post-build report
astro-doctor audit --max-eager 2 --max-js-kb 150 --format github

# Check per-page budgets after building the site
astro-doctor islands --max-eager 2 --max-js-kb 150 --json

# Check links, fragments, assets, and redirects
astro-doctor links --site https://example.org --json

# Check page metadata, indexable drafts, robots.txt and sitemaps
astro-doctor seo --dir apps/site --fail-on warning
astro-doctor seo --require-sitemap-coverage --require-json-ld --exclude "admin/**"

# Visit a running page and save a new Chrome performance trace
astro-doctor runtime http://localhost:4321 --wait-ms 2500 --trace trace.json

# Review potentially unused files and repeated templates
astro-doctor dead-code --dir apps/site --json
astro-doctor duplicates --dir apps/site --ignore "examples/**"
```

Use `--json` for details or `--format github` for workflow annotations and
[Quality](https://github.com/santi020k/astro-doctor/blob/main/docs/quality.md).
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

Run `audit`, `links`, `seo` or `islands` after `astro build`. They read static Astro settings
and detect split server builds. Override computed values with `--base /blog/` and
`--out-dir dist/client`. Set `--site https://example.org` to identify same-site links.
Repeat `--exclude` to skip matching output files or routes.

`links` follows HTML redirects and Cloudflare Pages `_redirects`. It groups repeated targets
and suggests `--base` when a common prefix explains missing files. `seo` can require matching
canonical URLs in sitemaps and JSON-LD. Repeat `--sitemap-origin https://docs.example.org` to
count and skip intentional cross-site entries. `audit` accepts both sets of checks.

Build commands and `repos` run offline and exit 1 on errors. Use `--fail-on warning` to include
warnings or `--fail-on off` to report only. Use `links --external` or `audit --external` only
on trusted builds. They request public HTTP(S) URLs including query strings.

These reports are independent of the health score. Build budgets use uncompressed local
JavaScript, including deferred islands and static imports. A failed budget counts as an error.
Runtime uses Chrome or Playwright Chromium. To install the matching browser, run
`pnpm dlx playwright-core@1.64.0 install chromium`. Keep traces private.
The source reports are advisory and never delete files.

### Configuration and baselines

In `doctor.config.ts`, use `'astro-doctor/use-astro-image': ['warn', { optimizedPaths: ['/generated/'] }]`
in `rules` or an override. Use `optimizedHelpers` to match named imports by `from` and `name`.
Alt text checks still apply. Set `allowDimensionedSvg` or `allowResponsive` to `false` to check those images too.

Version 2 baselines match by relative path, rule, severity, diagnostic reason and occurrence
count. Editing a message or moving a line keeps the match. Version 1 files still work.
Run `astro-doctor baseline prune` with the original settings to migrate matching entries
and remove resolved findings. Review the diff before committing the upgraded file.

## Programmatic API

```ts
import {
  formatConsoleReport,
  formatGithubReport,
  formatJsonReport,
  formatSarifReport,
  scan
} from '@santi020k/astro-doctor'

const result = await scan({ directory: process.cwd() })

console.log(formatConsoleReport(result))
// Other formatters support JSON, GitHub Actions annotations, and SARIF.
// result.diagnostics  — array of findings
// result.errorCount   — number of errors
// result.warningCount — number of warnings
// result.fileCount    — number of files included in scoring
```

## GitHub Actions

Set `require-files` or pass `--require-files` on the CLI to fail full scans that find no
`.astro` files. Empty changed-file scans still pass. Overlapping workspace scans count
each file once in its deepest selected project.

The Action compares pull requests with their base commit by default. Include the full
checkout history and grant write access to pull requests to allow summary comments.

```yaml
name: Astro Doctor
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: santi020k/astro-doctor@v2
        with:
          fail-on: error
          min-score: 90
```

## See Also

- [Full documentation](https://doctor.santi020k.com/docs)
- [`@santi020k/eslint-plugin-astro-doctor`](https://npmjs.com/package/@santi020k/eslint-plugin-astro-doctor) — the underlying ESLint plugin
- Inspired by [react-doctor](https://github.com/millionco/react-doctor) by Million Software, Inc

## License

MIT — [santi020k](https://santi020k.com)

## Resources

[Project overview](https://github.com/santi020k/astro-doctor/blob/main/README.md) · [License](https://github.com/santi020k/astro-doctor/blob/main/LICENSE)
