import { describe, expect, test } from 'vitest'

import { createReferenceResolver } from '../../src/utils/create-reference-resolver.js'

describe('createReferenceResolver', () => {
  test('substitutes alias captures literally and preserves glob patterns', () => {
    const resolver = createReferenceResolver({
      files: new Set(['src/components/$&.astro', 'src/components/nested/Card.astro']),
      publicDirectory: 'public',
      base: '/',
      compilerOptions: { paths: { '@ui/*': ['src/components/*'] } }
    })

    expect(resolver.resolvePath('src/pages/index.astro', '@ui/$&.astro')).toEqual(['src/components/$&.astro'])
    expect(resolver.resolveGlob('src/pages/index.astro', ['@ui/**/*.astro', '!@ui/$&.astro'])).toEqual([
      'src/components/nested/Card.astro'
    ])
  })
})
