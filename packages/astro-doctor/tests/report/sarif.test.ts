import { describe, expect, test } from 'vitest'

import { formatSarifReport, serializeSarifReport } from '../../src/report/sarif.js'
import { createScanResult } from '../../src/utils/create-scan-result.js'

describe('SARIF report', () => {
  test.each([
    ['src/pages/index.astro', 'src/pages/index.astro'],
    ['src/pages/[...slug] #1%.astro', 'src/pages/%5B...slug%5D%20%231%25.astro']
  ])('serializes diagnostics with relative URIs, rules, and fingerprints for %s', (filePath, uri) => {
    const rootDirectory = '/workspace'
    const result = createScanResult(
      [
        {
          ruleId: 'astro-doctor/no-set-html',
          severity: 'warning',
          message: 'Avoid set:html.',
          filePath: `/workspace/${filePath}`,
          line: 4,
          column: 8,
          category: 'security'
        }
      ],
      1
    )

    const report = formatSarifReport(result, rootDirectory)
    const sarifResult = report.runs[0].results[0]

    const reworded = formatSarifReport(
      {
        ...result,
        diagnostics: result.diagnostics.map(diagnostic => ({ ...diagnostic, message: 'Revised wording', line: 15 }))
      },
      rootDirectory
    )
    expect(reworded.runs[0].results[0]?.partialFingerprints).toEqual(sarifResult?.partialFingerprints)
    expect(report.version).toBe('2.1.0')
    expect(report.runs[0].tool.driver.rules[0]?.id).toBe('astro-doctor/no-set-html')
    expect(sarifResult?.locations[0].physicalLocation.artifactLocation.uri).toBe(uri)
    expect(sarifResult?.partialFingerprints.astroDoctorFingerprint).toHaveLength(64)
    expect(JSON.parse(serializeSarifReport(report, true))).toEqual(report)
  })

  test('includes project audit documentation and categories', () => {
    const result = createScanResult(
      [
        {
          ruleId: 'astro-doctor/no-disabled-origin-check',
          severity: 'warning',
          message: 'Enable origin checks.',
          filePath: '/workspace/astro.config.ts',
          line: 1,
          column: 1,
          category: 'security'
        }
      ],
      1
    )

    const rule = formatSarifReport(result, '/workspace').runs[0].tool.driver.rules[0]

    expect(rule?.properties.category).toBe('security')
    expect(rule?.helpUri).toContain('docs.astro.build')
  })

  test('includes official Astro rule metadata', () => {
    const result = createScanResult(
      [
        {
          ruleId: 'astro/jsx-a11y/iframe-has-title',
          severity: 'error',
          message: 'iframe elements must have a unique title property.',
          filePath: '/workspace/index.astro',
          line: 1,
          column: 1,
          category: 'accessibility'
        }
      ],
      1
    )

    const report = formatSarifReport(result, '/workspace')
    const rule = report.runs[0].tool.driver.rules[0]

    expect(rule?.properties.category).toBe('accessibility')
    expect(rule?.helpUri).toContain('eslint-plugin-astro')
  })
})
