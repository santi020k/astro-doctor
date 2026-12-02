import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  allTechnologies,
  effectiveRules,
  eslintPlan,
  getRule,
  loadProject,
  packageTechnologies,
  technologies,
} from '@santi020k/pawl'

import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript'

const pluginRoots = ['basic', 'extensions', 'formats', 'testing', 'tools', 'astro'].map(name =>
  dirname(fileURLToPath(import.meta.resolve(`@santi020k/eslint-config-${name}`))),
)

export const withPawlPolicy = async (configuration, root) => {
  const existing = await configuration
  const { detection } = await loadProject(root)
  const { policy } = await loadProject(dirname(import.meta.dirname))
  const packageFrameworks = packageTechnologies(detection)
  const plan = await eslintPlan({
    root,
    policy,
    biomeActive: false,
    typescript: detection.typescript,
    technologies: allTechnologies(detection),
    sharedTechnologies: technologies(detection),
    packages: Object.fromEntries(
      detection.workspace.packages.map(directory => [
        directory,
        {
          technologies: packageFrameworks[directory] ?? [],
          dependencies: detection.workspace.dependencies[directory] ?? [],
        },
      ]),
    ),
    rootDependencies: detection.rootDependencies,
    dependencies: detection.dependencies,
    runtimes: detection.runtimes,
    ignores: detection.ignores,
    pluginRoots,
  })
  const plugins = Object.assign(
    {},
    ...plan.config.map(block => block.plugins ?? {}),
    ...existing.map(block => block.plugins ?? {}),
  )
  const virtualTypedRules = Object.fromEntries(
    plan.config.flatMap(block =>
      Object.keys(block.rules ?? {}).flatMap(name => {
        const separator = name.lastIndexOf('/')
        const plugin = plugins[name.slice(0, separator)] ?? block.plugins?.[name.slice(0, separator)]

        return !policy.locked.includes(name) &&
          plugin?.rules?.[name.slice(separator + 1)]?.meta?.docs?.requiresTypeChecking
          ? [[name, 'off']]
          : []
      }),
    ),
  )

  const levels = effectiveRules(policy, { typescript: detection.typescript, technologies: allTechnologies(detection) })
  const ruleValue = name => {
    const level = levels.get(name)
    if (!level) throw new Error(`Missing Pawl policy level: ${name}`)
    const options = policy.options[name] ?? getRule(name)?.options?.eslint
    return options && level !== 'off' ? [level, ...options] : level
  }
  const importRules = {}
  for (const missing of plan.notEnforced) {
    if (missing.needs !== 'eslint-plugin-import' || !plugins.import?.rules?.[missing.rule.slice('import/'.length)]) {
      throw new Error(`Pawl cannot enforce ${missing.rule}: ${missing.needs}`)
    }
    importRules[missing.rule] = ruleValue(missing.rule)
  }

  return [
    ...existing.map(block => ({
      ...block,
      ...(block.rules
        ? {
            rules: Object.fromEntries(
              Object.entries(block.rules).filter(
                ([name]) =>
                  !name.startsWith('@stylistic/') && !name.startsWith('simple-import-sort/') && name !== 'import/order',
              ),
            ),
          }
        : {}),
    })),
    ...plan.config
      .filter(block => block.rules)
      .map(block => ({
        name: block.name,
        ...(block.files ? { files: block.files } : {}),
        ...(block.ignores ? { ignores: block.ignores } : {}),
        plugins: Object.fromEntries(
          Object.keys(block.rules).flatMap(name => {
            const prefix = name.slice(0, name.lastIndexOf('/'))
            const plugin = plugins[prefix] ?? block.plugins?.[prefix]

            return plugin ? [[prefix, plugin]] : []
          }),
        ),
        rules: block.rules,
      })),
    {
      name: 'local-pawl-import-x',
      files: ['**/*.{js,cjs,mjs,jsx,ts,cts,mts,tsx,astro}'],
      plugins: { import: plugins.import },
      settings: {
        'import-x/resolver-next': [
          createTypeScriptImportResolver({
            project: `${root}/${existsSync(`${root}/tsconfig.eslint.json`) ? 'tsconfig.eslint.json' : 'tsconfig.json'}`,
          }),
        ],
      },
      rules: importRules,
    },
    {
      name: 'local-vscode-runtime-module',
      files: ['packages/vscode-astro-doctor/**/*.{ts,cjs}'],
      settings: { 'import-x/core-modules': ['vscode'] },
    },
    {
      name: 'local-pawl-astro-locked-rules',
      files: ['**/*.astro'],
      settings: { 'import-x/core-modules': ['astro:components', 'astro:transitions'] },
      plugins: Object.fromEntries(
        policy.locked.flatMap(name => {
          const prefix = name.slice(0, name.lastIndexOf('/'))
          const plugin = plugins[prefix]
          return plugin ? [[prefix, plugin]] : []
        }),
      ),
      rules: Object.fromEntries(policy.locked.map(name => [name, ruleValue(name)])),
    },
    ...existing
      .filter(
        block =>
          block.name === 'eslint-config-typescript/untyped-files' ||
          block.name?.includes('virtual') ||
          block.name === 'integrations/markdown-code-blocks' ||
          block.name?.startsWith('local-'),
      )
      .map(block => ({
        ...block,
        ...(block.rules
          ? { rules: Object.fromEntries(Object.entries(block.rules).filter(([name]) => !policy.locked.includes(name))) }
          : {}),
      })),
    {
      name: 'local-untyped-processor-files',
      files: ['**/*.astro/**', '**/*.md/**', '**/*.mdx/**', '**/*.vue/**', '**/*.svelte/**'],
      rules: virtualTypedRules,
    },
  ]
}
