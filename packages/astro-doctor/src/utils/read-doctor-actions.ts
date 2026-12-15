import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { parseYAML } from 'confbox/yaml'
import { globSync } from 'glob'

import { isPlainObject } from './is-plain-object.js'

interface DoctorAction {
  readonly filePath: string
  readonly version: string
  readonly failOn?: string
  readonly threshold?: string
  readonly preset?: string
  readonly diffOnly: boolean
  readonly requireFiles: boolean
}

export const readDoctorActions = (directory: string): DoctorAction[] => {
  const actions: DoctorAction[] = []
  for (const filePath of globSync('.github/workflows/*.{yaml,yml}', { cwd: directory, nodir: true }).sort()) {
    const content = readFileSync(join(directory, filePath), 'utf8')
    if (!content.includes('santi020k/astro-doctor@')) continue
    let workflow: unknown
    try {
      workflow = parseYAML(content)
    } catch {
      continue
    }
    if (!isPlainObject(workflow) || !isPlainObject(workflow.jobs)) continue
    for (const job of Object.values(workflow.jobs)) {
      if (!isPlainObject(job) || !Array.isArray(job.steps)) continue
      for (const step of job.steps) {
        if (!isPlainObject(step) || typeof step.uses !== 'string') continue
        const version = /^santi020k\/astro-doctor@([\w./-]+)$/u.exec(step.uses)?.[1]
        if (!version) continue
        const inputs = isPlainObject(step.with) ? step.with : {}
        const value = (key: string): string | undefined => {
          const input = inputs[key]
          return typeof input === 'string' || typeof input === 'number' || typeof input === 'boolean'
            ? String(input)
            : undefined
        }
        actions.push({
          filePath,
          version,
          failOn: value('fail-on'),
          threshold: value('threshold'),
          preset: value('preset'),
          diffOnly: value('diff-only') === 'true',
          requireFiles: value('require-files') === 'true'
        })
      }
    }
  }
  return actions
}
