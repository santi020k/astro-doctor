# Add a New Rule to Astro Doctor

Search the existing rules for overlapping checks before adding a new lint rule to `@santi020k/eslint-plugin-astro-doctor`.

## Step 1 — Write the test first (TDD)

Create `packages/eslint-plugin-astro-doctor/tests/rules/<rule-name>.test.ts`:

```ts
import { RuleTester } from 'eslint'
import * as astroParser from 'astro-eslint-parser'
import { describe, it } from 'vitest'
import rule from '../../src/rules/<rule-name>.js'

RuleTester.describe = describe
RuleTester.it = it

const tester = new RuleTester({
  languageOptions: {
    parser: astroParser,
    parserOptions: { sourceType: 'module' },
  },
})

tester.run('astro-doctor/<rule-name>', rule, {
  valid: [
    // ✅ Cases that should NOT trigger the rule
    { code: `<div></div>`, filename: 'test.astro' },
  ],
  invalid: [
    // ❌ Cases that SHOULD trigger the rule
    {
      code: `<bad-element />`,
      filename: 'test.astro',
      errors: [{ messageId: 'yourMessageId' }],
    },
  ],
})
```

Run `pnpm --filter @santi020k/eslint-plugin-astro-doctor run test` — it should FAIL (RED).

## Step 2 — Implement the rule

Create `packages/eslint-plugin-astro-doctor/src/rules/<rule-name>.ts`:

```ts
import { forEachAstroElement, reportAstroNode } from '../utils/astro-ast.js'
import { createRule, isAstroFile } from '../utils/rule.js'

export default createRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'One-line description of the rule.',
      category: 'best-practices',
      recommended: true
    },
    messages: {
      yourMessageId: 'Message shown in the lint warning.'
    },
    schema: []
  },
  create(context) {
    if (!isAstroFile(context.filename)) return {}

    return {
      Program() {
        forEachAstroElement(context, elementNode => {
          if (elementNode.name === 'bad-element') reportAstroNode(context, elementNode, 'yourMessageId')
        })
      }
    }
  }
})
```

### Template traversal

Use `forEachAstroAttribute` to inspect directives. Compare `attributeNode.name` to the full
directive name, such as `client:load` or `set:html`. Check `attributeNode.staticValue` for
known values and handle dynamic expressions conservatively. The template helpers share a
traversal of JSX opening elements, including nested markup.

## Step 3 — Register the rule

Open `packages/eslint-plugin-astro-doctor/src/rules/index.ts` and add:

```ts
import ruleNameRule from './<rule-name>.js'

export const rules = {
  // ... existing rules
  '<rule-name>': ruleNameRule,
}

export const RECOMMENDED_RULES: Record<string, 'error' | 'warn' | 'off'> = {
  // ... existing rules
  'astro-doctor/<rule-name>': 'warn',
}
```

## Step 4 — Run tests (should be GREEN now)

```bash
pnpm --filter @santi020k/eslint-plugin-astro-doctor run test
```

## Step 5 — Document the rule

1. **Docs site** — Add an entry to `apps/docs/src/data/rules.ts` with all fields: `id`, `name`, `slug`, `category`, `severity`, `description`, `why`, `bad`, `good`. The `[slug].astro` page generates automatically.
2. **Docs rules index** — Verify that the generated index, rule page and navigation reflect the updated catalog.
3. **Preset counts** — Check the documented counts against `astro-doctor rules list --preset recommended --json` and the other presets.
4. **Agent skills** — Add the rule with before/after examples to `skills/SKILL.md` and `.agents/skills/astro-rules/SKILL.md`.
5. **READMEs** — Add it to the rules table in the root `README.md` and in `packages/eslint-plugin-astro-doctor/README.md`.
6. **Schema** — Add the rule name to `apps/docs/public/schema/config.json` under `properties.rules.properties`.
7. **llms.txt** — Update the rule list and any new template helpers used.

## Step 6 — Changeset

```bash
pnpm changeset
```

Select `minor` for a new rule (new public surface). Write: `feat(eslint-plugin): add <rule-name> rule`.

## Rule categories and default severities

| Category | Default severity | Examples |
|----------|-----------------|---------|
| `performance` | `warn` | `no-client-load-overuse`, `use-astro-image`, `no-blocking-script` |
| `accessibility` | `error` | `no-missing-alt`, `no-missing-lang` |
| `security` | `warn` | `no-set-html` |
| `best-practices` | `warn` | `prefer-class-list`, `no-process-env`, `prefer-content-collections` |
