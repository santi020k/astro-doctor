import { relative } from 'node:path'

import type { Diagnostic } from '../types.js'

const getSubject = (ruleId: string, message: string): string => {
  if (ruleId === 'astro-doctor/no-public-secret-env') return /\bPUBLIC_\w+/u.exec(message)?.[0] ?? ''
  if (ruleId === 'astro-doctor/no-legacy-astro-7-experimental-flags')
    return /experimental\.(\w+)/u.exec(message)?.[1] ?? ''
  return ruleId === 'astro-doctor/no-legacy-astro-7-markdown' ? (/markdown\.(\w+)/u.exec(message)?.[1] ?? '') : ''
}

export const getLegacyFingerprint = (fingerprint: string): string => {
  const [filePath, ruleId = '', severity, message = ''] = fingerprint.split('\0')
  return [filePath, ruleId, severity, getSubject(ruleId, message)].join('\0')
}

export const getDiagnosticFingerprint = (diagnostic: Diagnostic, rootDirectory: string, legacy = false): string => {
  const { ruleId, severity, message, messageId } = diagnostic
  const subject = getSubject(ruleId, message)
  const reason = legacy ? subject : (messageId ?? '')
  return [
    relative(rootDirectory, diagnostic.filePath).replaceAll('\\', '/'),
    ruleId,
    severity,
    reason,
    ...(!legacy && ruleId === 'astro-doctor/no-public-secret-env' && subject && subject !== reason ? [subject] : [])
  ].join('\0')
}
