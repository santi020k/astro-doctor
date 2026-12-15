import type { ImageRuleOptions } from '../types.js'
import { isPlainObject } from './is-plain-object.js'

const validPaths = (paths: unknown): boolean =>
  Array.isArray(paths) &&
  new Set(paths).size === paths.length &&
  paths.every((path: unknown) => typeof path === 'string' && /^\/[^/]/u.test(path))

const validHelpers = (helpers: unknown): boolean => {
  if (!Array.isArray(helpers)) return false
  const seen = new Set<string>()
  for (const helper of helpers) {
    if (!isPlainObject(helper) || Object.keys(helper).some(property => property !== 'from' && property !== 'name'))
      return false
    const { from, name } = helper
    if (typeof from !== 'string' || !from || typeof name !== 'string' || !name) return false
    const key = JSON.stringify([from, name])
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}

export const isImageRuleOptions = (value: unknown): value is ImageRuleOptions =>
  isPlainObject(value) &&
  Object.entries(value).every(([name, option]) => {
    if (name === 'optimizedPaths') return validPaths(option)
    return name === 'optimizedHelpers'
      ? validHelpers(option)
      : (name === 'allowDimensionedSvg' || name === 'allowResponsive') && typeof option === 'boolean'
  })
