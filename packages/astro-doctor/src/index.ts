export { loadConfig } from './config.js'
export {
  formatConsoleReport,
  formatGithubReport,
  formatJsonReport,
  formatSarifReport
} from './report/index.js'
export type { SarifReport } from './report/sarif.js'
export { scan } from './scanner/index.js'
export { computeScore, computeScoreLabel } from './scorer.js'
export type {
  AstroDoctorConfig,
  BaselineProgress,
  Diagnostic,
  FixChange,
  FixPreview,
  ImageRuleOptions,
  JsonReport,
  RuleSetting,
  ScanOptions,
  ScanResult,
  ScanTimings,
  ScoreLabel,
  Severity
} from './types.js'
