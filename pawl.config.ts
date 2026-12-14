import { definePolicy } from '@santi020k/pawl'

export default definePolicy({
  extends: ['@santi020k/pawl-policy'],
  packs: ['javascript', 'typescript', 'unicorn', 'node', 'promise', 'yaml', 'markdown', 'cspell', 'toml', 'tailwind'],
  ignore: [
    '**/CHANGELOG.md',
    'agent/skills/lumen-ui/**',
    'apps/docs/public/og/manifest.json',
    'apps/docs/src/lib/generated-social-image.ts'
  ],
  biomeOptions: {
    'vitest/consistent-test-it': { function: 'test', withinDescribe: 'test' }
  },
  overrides: [
    {
      files: [
        'packages/astro-doctor/bin/**/*.ts',
        'packages/astro-doctor/src/cli.ts',
        'packages/astro-doctor/src/init.ts',
        'packages/astro-doctor/src/install.ts',
        'packages/astro-doctor/src/lsp.ts',
        'packages/astro-doctor/src/multi-project.ts',
        'packages/astro-doctor/src/report/console.ts',
        'packages/astro-doctor/src/rules-explain.ts',
        'packages/astro-doctor/src/why.ts'
      ],
      rules: {
        'no-console': 'off',
        'n/hashbang': 'off',
        'n/no-process-exit': 'off',
        'n/no-unpublished-import': 'off'
      }
    },
    {
      // HACK: Biome cannot resolve Astro virtual modules or .astro default exports; `astro check` validates them.
      files: ['apps/docs/**/*.astro'],
      rules: { 'import/no-unresolved': 'off' }
    },
    {
      files: ['apps/docs/src/env.d.ts'],
      rules: { '@typescript-eslint/triple-slash-reference': 'off' }
    },
    {
      files: ['packages/vscode-astro-doctor/src/extension.ts', 'packages/vscode-astro-doctor/tests/extension.test.ts'],
      rules: { 'import/no-extraneous-dependencies': 'off' }
    },
    {
      // HACK: these read runtime or CI environment outside cached Turbo build outputs; declaring them would leak CI state into tests.
      files: [
        'apps/docs/playwright.config.ts',
        'apps/docs/tests/**',
        'packages/*/src/**',
        'packages/*/tests/**',
        'scripts/**'
      ],
      rules: { 'turbo/no-undeclared-env-vars': 'off' }
    }
  ]
})
