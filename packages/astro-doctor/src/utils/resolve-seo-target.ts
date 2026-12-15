import type { BuiltSite } from '../analysis/built-site.js'

export const resolveSeoTarget = (site: BuiltSite, url: URL) => {
  const destination = site.resolveRedirect(url)
  const redirect = !destination || (destination.href !== url.href && !site.isRewrite(url))
  const path = destination?.origin === url.origin ? site.lookup(destination) : undefined

  return { redirect, path }
}
