import type { Rule } from 'eslint'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const getRuleOptions = (context: Rule.RuleContext): Readonly<Record<string, unknown>> => {
  const options: unknown = context.options[0]

  return isRecord(options) ? options : {}
}
