import type { Build } from './open-build.js'

export const getPageUrl = (filePath: string, build: Build): URL => {
  const route = filePath
    .split('/')
    .map(encodeURIComponent)
    .join('/')
    .replace(/(^|\/)index\.html$/u, '$1')
  return new URL(build.base + route, build.origin)
}
