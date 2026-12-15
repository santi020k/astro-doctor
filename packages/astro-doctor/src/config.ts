import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { ASTRO_ESLINT_PLUGINS, rules as templateRules } from '@santi020k/eslint-plugin-astro-doctor'

import { parseJSON5 } from 'confbox'
import { createJiti } from 'jiti'
import { isPresetName, type RuleSeverity } from './presets.js'
import { getProjectRuleMeta } from './project-rules.js'
import type { AstroDoctorConfig, RuleSetting } from './types.js'
import { getRuleSuggestion } from './utils/get-rule-suggestion.js'
import { isImageRuleOptions } from './utils/is-image-rule-options.js'
import { isPlainObject } from './utils/is-plain-object.js'
import { parseStaticConfig } from './utils/parse-static-config.js'

const CONFIG_FILE_NAMES = [
  'doctor.config.ts',
  'doctor.config.js',
  'doctor.config.mjs',
  'doctor.config.cjs',
  'doctor.config.json',
  'doctor.config.jsonc'
] as const

const jiti = createJiti(import.meta.url)
const VALID_FAIL_ON = new Set(['error', 'warning', 'off'])
const VALID_RULE_VALUES = new Set(['error', 'warn', 'off'])
const isFailOnValue = (value: unknown): value is NonNullable<AstroDoctorConfig['failOn']> =>
  typeof value === 'string' && VALID_FAIL_ON.has(value)

const isRuleSeverity = (value: unknown): value is RuleSeverity =>
  typeof value === 'string' && VALID_RULE_VALUES.has(value)

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => typeof item === 'string')

const describeConfigValue = (value: unknown): string => {
  if (typeof value === 'string') return value

  if (typeof value === 'number' || typeof value === 'boolean') return `${value}`

  if (value === null) return 'null'

  return value === undefined ? 'undefined' : JSON.stringify(value)
}

const validateFailOn = (failOn: unknown): AstroDoctorConfig['failOn'] => {
  if (failOn === undefined) return undefined

  if (isFailOnValue(failOn)) return failOn

  throw new Error(`Invalid failOn value "${describeConfigValue(failOn)}". Expected "error", "warning", or "off".`)
}

const validatePreset = (preset: unknown): AstroDoctorConfig['preset'] => {
  if (preset === undefined) return undefined

  if (isPresetName(preset)) return preset

  throw new Error(
    `Invalid preset value "${describeConfigValue(preset)}". Expected "recommended", "strict", "ci", or "all".`
  )
}

const validateThreshold = (threshold: unknown): AstroDoctorConfig['threshold'] => {
  if (threshold === undefined) return undefined

  if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
    throw new TypeError(`Invalid threshold: expected a number 0–100, got "${describeConfigValue(threshold)}".`)
  }

  if (threshold < 0 || threshold > 100) {
    throw new RangeError(`threshold must be between 0 and 100, got ${threshold}.`)
  }

  return threshold
}

const validateIgnore = (ignore: unknown): AstroDoctorConfig['ignore'] => {
  if (ignore === undefined) return undefined

  if (isStringArray(ignore)) return ignore

  throw new TypeError('Config ignore must be an array of glob strings.')
}

const validateProjects = (projects: unknown): AstroDoctorConfig['projects'] => {
  if (projects === undefined) return undefined

  if (isStringArray(projects)) return projects

  throw new TypeError('Config projects must be an array of package names or paths.')
}

const validateRuleId = (ruleId: string, location: string): void => {
  if (ruleId.startsWith('astro-doctor/')) {
    if (Object.hasOwn(templateRules, ruleId.slice('astro-doctor/'.length)) || getProjectRuleMeta(ruleId)) return
  } else if (ruleId.startsWith('astro/')) {
    if (Object.hasOwn(ASTRO_ESLINT_PLUGINS.astro?.rules ?? {}, ruleId.slice('astro/'.length))) return
  } else {
    return
  }

  throw new Error(`Unknown rule "${ruleId}" in ${location}.${getRuleSuggestion(ruleId)}`)
}

const validateRules = (rules: unknown, location = 'rules'): AstroDoctorConfig['rules'] => {
  if (rules === undefined) return undefined

  if (!isPlainObject(rules)) {
    throw new TypeError(`Config ${location} must be a plain object.`)
  }

  const settings = new Map<string, RuleSetting>()
  for (const [ruleId, ruleValue] of Object.entries(rules)) {
    validateRuleId(ruleId, location)

    if (ruleId === 'astro-doctor/use-astro-image' && Array.isArray(ruleValue)) {
      const tuple: readonly unknown[] = ruleValue
      const [severity, options, ...extra] = tuple
      if (!isRuleSeverity(severity) || !isImageRuleOptions(options) || extra.length) {
        throw new TypeError(`Invalid rule value for "${ruleId}" in ${location}. Expected [severity, image options].`)
      }
      settings.set(ruleId, [severity, options])
      continue
    }

    if (!isRuleSeverity(ruleValue)) {
      throw new Error(
        `Invalid rule value for "${ruleId}": "${describeConfigValue(ruleValue)}". Expected "error", "warn", or "off".`
      )
    }
    settings.set(ruleId, ruleValue)
  }

  return Object.fromEntries(settings)
}

const validateOverrides = (overrides: unknown): AstroDoctorConfig['overrides'] => {
  if (overrides === undefined) return undefined

  if (!Array.isArray(overrides)) {
    throw new TypeError('Config overrides must be an array.')
  }

  return overrides.map((override, overrideIndex) => {
    if (!isPlainObject(override)) {
      throw new TypeError(`Config overrides[${overrideIndex}] must be a plain object.`)
    }

    if (!isStringArray(override.files) || override.files.length === 0) {
      throw new TypeError(`Config overrides[${overrideIndex}].files must be a non-empty array of glob strings.`)
    }

    const rules = validateRules(override.rules, `overrides[${overrideIndex}].rules`)

    if (rules === undefined) {
      throw new TypeError(`Config overrides[${overrideIndex}].rules is required.`)
    }

    return {
      files: override.files,
      rules
    }
  })
}

const validateConfig = (config: Record<string, unknown>): AstroDoctorConfig => {
  const preset = validatePreset(config.preset)
  const failOn = validateFailOn(config.failOn)
  const threshold = validateThreshold(config.threshold)
  const ignore = validateIgnore(config.ignore)
  const rules = validateRules(config.rules)
  const overrides = validateOverrides(config.overrides)
  const projects = validateProjects(config.projects)

  return {
    ...(preset === undefined ? {} : { preset }),
    ...(failOn === undefined ? {} : { failOn }),
    ...(threshold === undefined ? {} : { threshold }),
    ...(ignore === undefined ? {} : { ignore }),
    ...(rules === undefined ? {} : { rules }),
    ...(overrides === undefined ? {} : { overrides }),
    ...(projects === undefined ? {} : { projects })
  }
}

const extractConfig = (imported: unknown): AstroDoctorConfig => {
  if (!isPlainObject(imported)) {
    throw new TypeError('Config module must export a plain object')
  }

  const config = 'default' in imported ? imported.default : imported

  if (!isPlainObject(config)) {
    throw new TypeError('Config default export must be a plain object')
  }

  return validateConfig(config)
}

const loadJsonConfig = (filePath: string): AstroDoctorConfig => {
  const content = readFileSync(filePath, 'utf8')
  const parsed: unknown = parseJSON5(content)

  return extractConfig(parsed)
}

const loadModuleConfig = async (filePath: string): Promise<AstroDoctorConfig> => {
  const imported: unknown = await jiti.import(filePath)

  return extractConfig(imported)
}

interface StaticDoctorConfig {
  readonly filePath: string
  readonly config: AstroDoctorConfig
}

export const readStaticDoctorConfig = (directory: string): StaticDoctorConfig | null | undefined => {
  const fileName = CONFIG_FILE_NAMES.find(candidate => existsSync(resolve(directory, candidate)))
  if (!fileName) return
  const filePath = resolve(directory, fileName)
  try {
    if (fileName.endsWith('.json') || fileName.endsWith('.jsonc')) return { filePath, config: loadJsonConfig(filePath) }
    const content = readFileSync(filePath, 'utf8')
    const value = parseStaticConfig(fileName, content)?.property()?.value
    if (!value) return null
    const literal: unknown = parseJSON5(content.slice(value.pos, value.end))
    return { filePath, config: extractConfig(literal) }
  } catch {
    return null
  }
}

export const loadConfig = async (directory: string): Promise<AstroDoctorConfig | null> => {
  const fileName = CONFIG_FILE_NAMES.find(candidate => existsSync(resolve(directory, candidate)))

  if (!fileName) return null

  const filePath = resolve(directory, fileName)

  try {
    return fileName.endsWith('.json') || fileName.endsWith('.jsonc')
      ? loadJsonConfig(filePath)
      : await loadModuleConfig(filePath)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)

    throw new Error(`Failed to load ${fileName}: ${message}`, { cause: error })
  }
}
