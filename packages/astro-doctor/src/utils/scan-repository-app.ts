import { getPresetRules } from '../presets.js'
import { scan } from '../scanner/index.js'
import type { ScanResult } from '../types.js'

export const scanRepositoryApp = (
  directory: string,
  ignore: readonly string[],
  templateFiles?: readonly string[]
): Promise<ScanResult> =>
  scan({
    directory,
    ignore,
    files: templateFiles,
    templateOnly: templateFiles !== undefined,
    rules: getPresetRules('recommended'),
    cache: false,
    failOnParseError: false
  })
