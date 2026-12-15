import type { RuleCategory } from '@santi020k/eslint-plugin-astro-doctor'

import type { PresetName, RuleSeverity } from './presets.js'

export type Severity = 'error' | 'warning'

/** Per-category health scores (0–100 each, same scale as the overall score). */
export interface ScoreBreakdown {
  readonly performance: number
  readonly accessibility: number
  readonly security: number
  readonly 'best-practices': number
}

/** Letter grade for the health score (S = 100, A = 90–99, B = 75–89, C = 60–74, D = 40–59, F = 0–39) */
export type ScoreLabel = 'S' | 'A' | 'B' | 'C' | 'D' | 'F'

export interface Diagnostic {
  readonly ruleId: string
  readonly severity: Severity
  readonly message: string
  readonly messageId?: string
  readonly filePath: string
  readonly line: number
  readonly column: number
  readonly category: RuleCategory
}

export interface ScanTimings {
  readonly discoveryMs: number
  readonly auditMs: number
  readonly lintMs: number
  readonly totalMs: number
  readonly cacheEnabled: boolean
}

export interface FixChange {
  readonly filePath: string
  readonly diff: string
}

export interface FixPreview {
  readonly changes: readonly FixChange[]
  readonly fixedCount: number
  readonly remainingCount: number
}

export interface BaselineProgress {
  readonly newCount: number
  readonly existingCount: number
  readonly resolvedCount?: number
}

export interface ScanResult {
  readonly fixPreview?: FixPreview
  readonly baselineProgress?: BaselineProgress
  readonly diagnostics: readonly Diagnostic[]
  readonly fileCount: number
  readonly astroFileCount?: number
  readonly errorCount: number
  readonly warningCount: number

  /** Health score 0–100. Penalizes errors by 25 and warnings by 10 per file. */
  readonly score: number
  readonly scoreLabel: ScoreLabel

  /** Per-category health scores using the same penalty formula as the overall score. */
  readonly scoreBreakdown: ScoreBreakdown
  readonly timings?: ScanTimings
}

export interface ImageRuleOptions {
  readonly allowDimensionedSvg?: boolean
  readonly allowResponsive?: boolean
  readonly optimizedPaths?: readonly string[]
  readonly optimizedHelpers?: readonly { readonly from: string; readonly name: string }[]
}

export type RuleSetting = RuleSeverity | readonly [RuleSeverity, ImageRuleOptions]

export interface RuleOverrideConfig {
  readonly files: readonly string[]
  readonly rules: Readonly<Record<string, RuleSetting>>
}

export interface ScanOptions {
  readonly directory: string
  readonly files?: readonly string[]
  readonly ignore?: readonly string[]
  readonly rules?: RuleOverrideConfig['rules']
  readonly overrides?: readonly RuleOverrideConfig[]

  /** Filter results to only these categories. When empty/undefined all categories are shown. */
  readonly categories?: readonly RuleCategory[]

  /** Apply safe ESLint fixes to scanned Astro files. */
  readonly fix?: boolean
  readonly fixDryRun?: boolean
  /** Set to false to report parse errors alongside other diagnostics. */
  readonly failOnParseError?: boolean
  readonly fixPreviewRoot?: string

  /** When true, skip lint entirely and return a clean result. */
  readonly noLint?: boolean
  readonly templateOnly?: boolean

  /** When true, ignore eslint-disable comments (audit mode). */
  readonly noRespectInlineDisables?: boolean

  /** Cache ESLint results using file contents. */
  readonly cache?: boolean
}

/** A single project's scan result within a multi-project run. */
export interface ProjectScanResult extends ScanResult {
  /** Display name of the project (package name or path). */
  readonly name: string

  /** Absolute path to the project root. */
  readonly directory: string
}

/** Shape of the machine-readable JSON report written by --json */
export interface JsonReport {
  readonly fixPreview?: FixPreview
  readonly baselineProgress?: BaselineProgress
  readonly $schema: string
  readonly schemaVersion: number
  readonly version: string
  readonly scoreModel: number
  readonly timestamp: string
  readonly directory: string
  readonly scope: 'full' | 'files' | 'changed'
  readonly fileCount: number
  readonly astroFileCount?: number
  readonly errorCount: number
  readonly warningCount: number
  readonly score: number
  readonly scoreLabel: ScoreLabel
  readonly scoreBreakdown: ScoreBreakdown
  readonly diagnostics: readonly Diagnostic[]

  /** Present when --project was used: per-project breakdown. */
  readonly projects?: readonly ProjectJsonEntry[]
}

/** Per-project entry in the JSON report's projects array. */
export interface ProjectJsonEntry {
  readonly name: string
  readonly directory: string
  readonly fileCount: number
  readonly astroFileCount?: number
  readonly errorCount: number
  readonly warningCount: number
  readonly score: number
  readonly scoreLabel: ScoreLabel
  readonly scoreBreakdown: ScoreBreakdown
  readonly diagnostics: readonly Diagnostic[]
}

/** Shape of doctor.config.ts / doctor.config.json */
export interface AstroDoctorConfig {
  readonly preset?: PresetName
  readonly rules?: RuleOverrideConfig['rules']

  /** Apply Astro template rule settings to matching file globs. */
  readonly overrides?: readonly RuleOverrideConfig[]
  readonly ignore?: readonly string[]
  readonly failOn?: 'error' | 'warning' | 'off'

  /** Exit 1 when the health score falls below this value (0–100). */
  readonly threshold?: number

  /**
   * Workspace projects to scan with --project.
   * Each entry is a package name or a relative path from the project root.
   * Overridden by the --project CLI flag.
   */
  readonly projects?: readonly string[]
}
