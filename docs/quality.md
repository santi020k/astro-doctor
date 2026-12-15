# Run Astro Doctor with Quality

Use [the example configuration](../examples/quality.yml) to check one Astro app with Quality. It separates source diagnostics from the build audit so you can run each at the right point in CI.

## Set up the app

Install the scoped Astro Doctor v2 package in the app that owns the build.

```sh
pnpm add -D @santi020k/astro-doctor@^2
```

Copy the example to `quality.yml` in that app. If the app already has a Quality configuration, merge the two entries under `custom` into it. Keep the other tools and tasks, and remove any duplicate invocation of Astro Doctor from your verification script.

The example enables both checks. For source checks alone, copy just `custom.astro-doctor`. Both entries use `pnpm exec` to run the locally installed binary. The `github-annotations` parser reads the rule ID, severity, path, line and column from `--format github` on your machine or in CI. The example fails on warnings and errors.

## Check source before building

```sh
quality check --only astro-doctor
```

With `file_mode: project`, Quality passes control to Astro Doctor for the whole app. In a changed-file run, Quality can use extensions and configuration filenames to select the check. Once selected, the check scans the full project. The source adapter includes `json` alongside `astro` so `package.json` can trigger a full check even when the checkout contains no templates. It uses `--require-files` to fail that case. Remove the flag for sites that intentionally have no `.astro` files.

## Audit the assembled build

```sh
pnpm run build
quality check --only astro-doctor-audit
```

Run this check after any deployment step that copies additional routes into the output. The audit inspects built links, metadata and client scripts. It does not build the app. If your Astro config calculates deployment settings dynamically, append the resolved values to the audit's `check_args`, for example `--base, /v5/, --out-dir, .astro-dist`.

An unfiltered `quality check` runs both enabled adapters. Use `quality check --exclude astro-doctor-audit` to run your other checks before the build is ready.

## Verify the integration

Run `quality check --only astro-doctor --format json` to inspect Quality's parsed diagnostics. A template containing `<img src="/hero.png" />` should produce both `no-missing-alt` and `use-astro-image` under the recommended preset. Keep the adapter's own output format set to `github` even when requesting JSON from Quality.

For an app-local configuration in a monorepo, run `quality --root apps/site check --only astro-doctor` from the repository root. Use the same app directory for the build and audit.
