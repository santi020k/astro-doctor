import type { RuleCategory } from '@santi020k/eslint-plugin-astro-doctor'

export const DEFAULT_DIAGNOSTIC_LINE_NUMBER = 1
export const DEFAULT_DIAGNOSTIC_COLUMN_NUMBER = 1
export const MINIMUM_THRESHOLD_SCORE = 0
export const MAXIMUM_THRESHOLD_SCORE = 100
export const CI_THRESHOLD_SCORE = 90
export const DISABLED_THRESHOLD_SCORE = -1
export const TELEMETRY_REQUEST_TIMEOUT_MS = 3000
export const MAXIMUM_SCORE_WITH_ERRORS = 89
export const MAXIMUM_SCORE_WITH_SECURITY_ERRORS = 74
export const REPORT_SCHEMA_VERSION = 1
export const SCORE_MODEL_VERSION = 2
export const SCAN_DURATION_PRECISION_DIGITS = 1
export const LSP_SCAN_DEBOUNCE_MS = 150
export const LEGACY_BASELINE_VERSION = 1
export const PERSISTENT_BASELINE_VERSION = 2
export const DEFAULT_BASELINE_FILE_NAME = '.astro-doctor-baseline.json'
export const DEFAULT_CACHE_DIRECTORY_NAME = '.astro-doctor/cache'
export const FIX_DIFF_CONTEXT_LINES = 3
export const WHY_NEARBY_LINES = 3
export const MAX_RULE_SUGGESTION_EDITS = 4
export const VALID_CATEGORIES: readonly RuleCategory[] = ['performance', 'accessibility', 'security', 'best-practices']
export const MIN_DUPLICATE_TEMPLATE_ELEMENTS = 4
export const BYTES_PER_KILOBYTE = 1000
export const DEFAULT_EAGER_ISLAND_LIMIT = 1
export const DEFAULT_OBSERVATION_MS = 1500
export const MAX_OBSERVATION_MS = 60000
export const RUNTIME_NAVIGATION_TIMEOUT_MS = 30000
export const SLOW_LCP_MS = 2500
export const HIGH_LAYOUT_SHIFT_SCORE = 0.1
export const LAYOUT_SHIFT_GAP_MS = 1000
export const LAYOUT_SHIFT_WINDOW_MS = 5000
export const LAYOUT_SHIFT_PRECISION_DIGITS = 3
export const TRACE_FILE_MODE = 0o600
export const ASTRO_CONFIG_FILE_NAMES = [
  'astro.config.ts',
  'astro.config.mjs',
  'astro.config.js',
  'astro.config.cjs',
  'astro.config.mts',
  'astro.config.cts'
]

export const MAX_REDIRECT_HOPS = 20
export const MINIMUM_BASE_MATCH_TARGETS = 3
export const MINIMUM_BASE_MATCH_RATIO = 0.8
export const REPOSITORY_GROUP_DIRECTORY_DEPTH = 3
export const MAX_CONSOLE_ISSUE_GROUPS = 30
export const REWRITE_STATUS = '200'
export const REDIRECT_STATUSES = new Set(['301', '302', '303', '307', '308', REWRITE_STATUS])
