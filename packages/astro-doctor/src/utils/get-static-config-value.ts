import typescript from 'typescript'

import { MISSING_PROPERTY, type StaticConfig } from './parse-static-config.js'

export const getStaticConfigValue = (
  config: StaticConfig,
  propertyName: string,
  defaultValue: string
): string | null | undefined => {
  const property = config.property(propertyName)

  if (property === MISSING_PROPERTY) return defaultValue

  const value = property?.value

  if (value?.kind === typescript.SyntaxKind.NullKeyword) return null

  return value && typescript.isStringLiteralLike(value) ? value.text : undefined
}
