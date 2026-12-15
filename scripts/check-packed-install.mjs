import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { getPackageManagerCommand } from './utils/get-package-manager-command.mjs'

const rootDirectory = dirname(dirname(fileURLToPath(import.meta.url)))
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'astro-doctor-packed-install-'))
const tarballDirectory = join(temporaryDirectory, 'tarballs')
const packageManagerExecutable = process.env.npm_execpath

if (!packageManagerExecutable) {
  throw new Error('This check must be run through pnpm')
}

const packageDirectories = [
  join(rootDirectory, 'packages/eslint-plugin-astro-doctor'),
  join(rootDirectory, 'packages/astro-doctor')
]

try {
  mkdirSync(tarballDirectory, { recursive: true })

  const tarballsByPackage = new Map()

  for (const packageDirectory of packageDirectories) {
    const packageManifest = JSON.parse(readFileSync(join(packageDirectory, 'package.json'), 'utf8'))

    const existingTarballs = new Set(readdirSync(tarballDirectory))

    execFileSync(
      ...getPackageManagerCommand(packageManagerExecutable, ['pack', '--pack-destination', tarballDirectory]),
      {
        cwd: packageDirectory,
        stdio: 'pipe'
      }
    )

    const tarballName = readdirSync(tarballDirectory).find(fileName => !existingTarballs.has(fileName))

    if (!tarballName) {
      throw new Error(`pnpm pack did not create a tarball for ${packageManifest.name}`)
    }

    tarballsByPackage.set(packageManifest.name, join(tarballDirectory, tarballName))
  }

  const tarballDependencies = Object.fromEntries(
    [...tarballsByPackage].map(([packageName, tarball]) => [packageName, `file:${tarball}`])
  )

  const manifest = {
    dependencies: {
      ...tarballDependencies,
      eslint: JSON.parse(readFileSync(join(rootDirectory, 'node_modules/eslint/package.json'), 'utf8')).version
    },
    name: 'astro-doctor-packed-install',
    pnpm: {
      overrides: tarballDependencies
    },
    private: true,
    type: 'module',
    version: '0.0.0'
  }

  writeFileSync(join(temporaryDirectory, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)

  execFileSync(
    ...getPackageManagerCommand(packageManagerExecutable, [
      'install',
      '--config.engine-strict=true',
      '--ignore-scripts',
      '--no-lockfile',
      '--strict-peer-dependencies'
    ]),
    {
      cwd: temporaryDirectory,
      stdio: 'inherit'
    }
  )

  const pluginManifest = JSON.parse(
    readFileSync(join(temporaryDirectory, 'node_modules/@santi020k/eslint-plugin-astro-doctor/package.json'), 'utf8')
  )

  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `
        import { ESLint } from 'eslint'
        import astroDoctorPlugin, {
          RECOMMENDED_RULES,
        } from '@santi020k/eslint-plugin-astro-doctor'

        const eslint = new ESLint({
          overrideConfigFile: true,
          overrideConfig: [{
            ...astroDoctorPlugin.configs.recommended,
            rules: RECOMMENDED_RULES,
          }],
        })
        const [result] = await eslint.lintText(
          '---\\nconst title: string = "hello"\\n---\\n<html><body><img src="/hero.jpg"></body></html>',
          { filePath: 'fixture.astro' },
        )
        const ruleIds = result.messages.map((message) => message.ruleId)
        const expectedRuleIds = [
          'astro-doctor/no-missing-alt',
          'astro-doctor/no-missing-lang',
        ]

        if (
          result.fatalErrorCount > 0 ||
          expectedRuleIds.some((ruleId) => !ruleIds.includes(ruleId))
        ) {
          throw new Error(JSON.stringify(result.messages))
        }

        const all = new ESLint({
          overrideConfigFile: true,
          overrideConfig: [astroDoctorPlugin.configs.all],
        })
        const [clean] = await all.lintText('<p>Hello</p>', { filePath: 'clean.astro' })
        if (clean.messages.length > 0) throw new Error(JSON.stringify(clean.messages))
        const [missing] = await all.lintText('<html><body><img src="/hero.jpg" /></body></html>', {
          filePath: 'missing.astro',
        })
        if (expectedRuleIds.some((ruleId) => !missing.messages.some((message) => message.ruleId === ruleId))) {
          throw new Error(JSON.stringify(missing.messages))
        }
      `
    ],
    {
      cwd: temporaryDirectory,
      env: { ...process.env, NODE_PATH: '' },
      stdio: 'pipe'
    }
  )

  const astroDoctorManifest = JSON.parse(
    readFileSync(join(temporaryDirectory, 'node_modules/@santi020k/astro-doctor/package.json'), 'utf8')
  )

  const astroDoctorBinPath = join(temporaryDirectory, 'node_modules/@santi020k/astro-doctor/dist/bin/astro-doctor.js')

  const installTargetDirectory = join(temporaryDirectory, 'install-target')

  mkdirSync(installTargetDirectory, { recursive: true })

  writeFileSync(join(installTargetDirectory, 'index.astro'), '<p>Hello</p>')
  execFileSync(process.execPath, [astroDoctorBinPath, '--preset', 'all', '--json', '--threshold', '100'], {
    cwd: installTargetDirectory,
    env: { ...process.env, ASTRO_DOCTOR_NO_TELEMETRY: '1', NODE_PATH: '' },
    stdio: 'pipe'
  })

  execFileSync(process.execPath, [astroDoctorBinPath, 'install', '-y', '--agent-hooks'], {
    cwd: installTargetDirectory,
    stdio: 'pipe'
  })

  const installedSkillFiles = [
    join(installTargetDirectory, 'skills/astro-doctor.md'),
    join(installTargetDirectory, '.claude/skills/astro-doctor.md'),
    join(installTargetDirectory, '.cursor/rules/astro-doctor.mdc')
  ]

  for (const installedSkillFile of installedSkillFiles) {
    if (!existsSync(installedSkillFile)) {
      throw new Error(`Expected astro-doctor install to create ${installedSkillFile}`)
    }

    if (readFileSync(installedSkillFile, 'utf8') !== readFileSync(join(rootDirectory, 'skills/SKILL.md'), 'utf8')) {
      throw new Error(`Expected ${installedSkillFile} to match the packaged skill source`)
    }
  }

  const installedWorkflowPath = join(installTargetDirectory, '.github/workflows/astro-doctor.yml')

  const installedWorkflow = readFileSync(installedWorkflowPath, 'utf8')

  if (
    !installedWorkflow.includes('contents: read') ||
    !installedWorkflow.includes('pull-requests: write') ||
    installedWorkflow.includes('paths:') ||
    installedWorkflow.includes('github-token:')
  ) {
    throw new Error(
      `Expected ${installedWorkflowPath} to grant contents:read and pull-requests:write, got:\n${installedWorkflow}`
    )
  }

  process.stdout.write(
    `Packed Astro Doctor ${pluginManifest.version} installed and linted with ` +
      `Node.js ${process.version}.\n` +
      `Verified astro-doctor@${astroDoctorManifest.version} CLI install -y --agent-hooks ` +
      'produced non-empty skill files and a correctly scoped workflow.\n'
  )
} finally {
  rmSync(temporaryDirectory, { force: true, recursive: true })
}
