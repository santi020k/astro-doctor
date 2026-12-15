import { lstatSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'

import { discoverAstroFiles } from '../scanner/file-discovery.js'
import { getTemplateSubtrees } from '../utils/get-template-subtrees.js'

interface TemplateLocation {
  readonly filePath: string
  readonly line: number
  readonly column: number
}

interface DuplicateGroup {
  readonly elementCount: number
  readonly occurrences: readonly TemplateLocation[]
}

export interface DuplicatesReport {
  readonly fileCount: number
  readonly skippedFiles: readonly string[]
  readonly groups: readonly DuplicateGroup[]
}

interface CandidateGroup {
  readonly elementCount: number
  readonly occurrences: TemplateLocation[]
  readonly parents: Set<string | undefined>
}

export const analyzeDuplicates = async (
  directory: string,
  ignore: readonly string[] = []
): Promise<DuplicatesReport> => {
  const files = await discoverAstroFiles(directory, ignore)
  const skippedFiles: string[] = []
  const candidates = new Map<string, CandidateGroup>()

  for (const file of files) {
    const filePath = relative(directory, file).replaceAll('\\', '/')

    let subtrees: ReturnType<typeof getTemplateSubtrees>

    try {
      if (!lstatSync(file).isFile()) {
        skippedFiles.push(filePath)

        continue
      }

      subtrees = getTemplateSubtrees(readFileSync(file, 'utf8'))
    } catch {
      skippedFiles.push(filePath)

      continue
    }

    for (const { digest, parentDigest, elementCount, line, column } of subtrees) {
      const candidate = candidates.get(digest) ?? {
        elementCount,
        occurrences: [],
        parents: new Set<string | undefined>()
      }

      candidate.occurrences.push({ filePath, line, column })
      candidate.parents.add(parentDigest)
      candidates.set(digest, candidate)
    }
  }

  const groups: DuplicateGroup[] = []

  for (const { elementCount, occurrences, parents } of candidates.values()) {
    if (occurrences.length <= 1) continue

    const [parentDigest] = parents
    const parent = parentDigest && candidates.get(parentDigest)

    if (parents.size === 1 && parent && parent.occurrences.length > 1) continue

    groups.push({ elementCount, occurrences })
  }

  groups.sort((first, second) => second.elementCount - first.elementCount)

  return { fileCount: files.length, skippedFiles, groups }
}

export const formatDuplicates = (report: DuplicatesReport): string => {
  const { fileCount, groups, skippedFiles } = report
  const lines = [
    `Duplicate templates · ${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${groups.length} ${groups.length === 1 ? 'group' : 'groups'}`
  ]

  for (const { elementCount, occurrences } of groups) {
    lines.push('', `${elementCount} elements · ${occurrences.length} occurrences`)

    for (const { filePath, line, column } of occurrences) {
      lines.push(`  ${filePath}:${line}:${column}`)
    }
  }

  if (groups.length) lines.push('', 'Consider extracting the repeated markup into a shared Astro component.')
  if (skippedFiles.length)
    lines.push('', 'Skipped linked, unreadable, or invalid templates', ...skippedFiles.map(file => `  ${file}`))

  return lines.join('\n')
}
