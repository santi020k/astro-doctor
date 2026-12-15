import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { ASTRO_CONFIG_FILE_NAMES } from '../constants.js'

import { parseStaticConfig, type StaticConfig } from './parse-static-config.js'

export interface AstroConfigFile {
  readonly projectPath: string
  readonly content: string
  readonly config?: StaticConfig
}

export const readAstroConfig = (directory: string): AstroConfigFile | undefined => {
  const projectPath = ASTRO_CONFIG_FILE_NAMES.find(name => existsSync(resolve(directory, name)))

  if (!projectPath) return undefined

  const content = readFileSync(resolve(directory, projectPath), 'utf8')

  return { projectPath, content, config: parseStaticConfig(projectPath, content) }
}
