import { createHash } from 'node:crypto'
import { relative } from 'node:path'

import { getRuleMetadata } from '../rule-catalog.js'
import type { Diagnostic, ScanResult } from '../types.js'
import { getDiagnosticFingerprint } from '../utils/get-diagnostic-fingerprint.js'
import { getPackageVersion } from '../utils/get-package-version.js'

const SARIF_SCHEMA_URL = 'https://json.schemastore.org/sarif-2.1.0.json'
const SARIF_VERSION = '2.1.0'

interface SarifRule {
  readonly id: string
  readonly name: string
  readonly shortDescription: {
    readonly text: string
  }
  readonly helpUri?: string
  readonly properties: {
    readonly category: string
  }
}

interface SarifResult {
  readonly ruleId: string
  readonly level: 'error' | 'warning'
  readonly message: {
    readonly text: string
  }
  readonly locations: readonly [
    {
      readonly physicalLocation: {
        readonly artifactLocation: {
          readonly uri: string
        }
        readonly region: {
          readonly startLine: number
          readonly startColumn: number
        }
      }
    }
  ]
  readonly partialFingerprints: {
    readonly astroDoctorFingerprint: string
  }
}

export interface SarifReport {
  readonly $schema: string
  readonly version: string
  readonly runs: readonly [
    {
      readonly tool: {
        readonly driver: {
          readonly name: string
          readonly version: string
          readonly informationUri: string
          readonly rules: readonly SarifRule[]
        }
      }
      readonly results: readonly SarifResult[]
      readonly properties: {
        readonly score: number
        readonly scoreLabel: string
        readonly fileCount: number
      }
    }
  ]
}

const getArtifactUri = (filePath: string): string => filePath.split(/[\\/]/u).map(encodeURIComponent).join('/')

const createFingerprint = (diagnostic: Diagnostic, rootDirectory: string): string =>
  createHash('sha256').update(getDiagnosticFingerprint(diagnostic, rootDirectory)).digest('hex')

const formatRule = (ruleId: string): SarifRule => {
  const { description, category, docs: helpUri } = getRuleMetadata(ruleId)
  const formattedRule: SarifRule = {
    id: ruleId,
    name: ruleId.replace('astro-doctor/', ''),
    shortDescription: { text: description },
    properties: { category }
  }

  return helpUri === undefined ? formattedRule : { ...formattedRule, helpUri }
}

const formatResult = (diagnostic: Diagnostic, rootDirectory: string): SarifResult => ({
  ruleId: diagnostic.ruleId,
  level: diagnostic.severity,
  message: {
    text: diagnostic.message
  },
  locations: [
    {
      physicalLocation: {
        artifactLocation: {
          uri: getArtifactUri(relative(rootDirectory, diagnostic.filePath))
        },
        region: {
          startLine: diagnostic.line,
          startColumn: diagnostic.column
        }
      }
    }
  ],
  partialFingerprints: {
    astroDoctorFingerprint: createFingerprint(diagnostic, rootDirectory)
  }
})

export const formatSarifReport = (result: ScanResult, rootDirectory: string): SarifReport => {
  const ruleIds = [...new Set(result.diagnostics.map(diagnostic => diagnostic.ruleId))].sort()

  return {
    $schema: SARIF_SCHEMA_URL,
    version: SARIF_VERSION,
    runs: [
      {
        tool: {
          driver: {
            name: 'Astro Doctor',
            version: getPackageVersion(),
            informationUri: 'https://doctor.santi020k.com',
            rules: ruleIds.map(formatRule)
          }
        },
        results: result.diagnostics.map(diagnostic => formatResult(diagnostic, rootDirectory)),
        properties: {
          score: result.score,
          scoreLabel: result.scoreLabel,
          fileCount: result.fileCount
        }
      }
    ]
  }
}

export const serializeSarifReport = (report: SarifReport, compact: boolean): string =>
  compact ? JSON.stringify(report) : JSON.stringify(report, null, 2)
