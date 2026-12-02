import { defineConfig, Extension, Tool } from '@santi020k/eslint-config-basic'

import { withPawlPolicy } from '../../scripts/pawl-eslint.mjs'

export default await withPawlPolicy(
  defineConfig(
    {
      extensions: [Extension.Unicorn],
      tailwind: {
        noUnknownClasses: false,
      },
      tools: [Tool.Cspell],
    },
    {
      name: 'local-browser-sequences',
      files: ['tests/docs.spec.ts'],
      rules: { 'no-await-in-loop': 'off' },
    },
    {
      name: 'local-astro-template',
      files: ['**/*.astro'],
      rules: {
        '@typescript-eslint/no-misused-promises': 'off',
        '@typescript-eslint/restrict-template-expressions': 'off',
        '@stylistic/indent': 'off',
        '@stylistic/jsx-closing-tag-location': 'off',
        '@stylistic/max-len': 'off',
        'better-tailwindcss/enforce-consistent-class-order': 'off',
        'better-tailwindcss/no-unknown-classes': 'off',
      },
    },
    {
      name: 'local-astro-fragment',
      files: ['src/pages/index.astro'],
      rules: {
        // HACK: Astro exposes inline JSX fragments to type-aware rules as parser-generated `any`.
        '@typescript-eslint/no-unsafe-assignment': 'off',
      },
    },
    {
      name: 'local-astro-generated-types',
      files: ['src/env.d.ts'],
      rules: {
        '@typescript-eslint/triple-slash-reference': 'off',
      },
    },
  ),
  import.meta.dirname,
)
