import { request as requestHttp } from 'node:http'
import { request as requestHttps } from 'node:https'
import { isIP } from 'node:net'

import { isPublicAddress } from '../utils/is-public-address.js'
import { lookupPublicAddresses } from '../utils/lookup-public-addresses.js'

import {
  EXTERNAL_LINK_TIMEOUT_MS,
  HTTP_REDIRECT_STATUSES,
  HTTP_RETRY_GET_STATUSES,
  HTTP_SUCCESS_MAX_STATUS,
  HTTP_SUCCESS_MIN_STATUS,
  MAX_EXTERNAL_LINK_CONCURRENCY,
  MAX_EXTERNAL_LINK_REDIRECTS,
  NONPUBLIC_ADDRESS_REASON
} from './constants.js'

interface LinkResponse {
  readonly status: number
  readonly location?: string
}

const readHeaders = (url: URL, signal: AbortSignal, method: 'GET' | 'HEAD'): Promise<LinkResponse> =>
  new Promise((resolve, reject) => {
    const request = url.protocol === 'https:' ? requestHttps : requestHttp
    const options = { agent: false, method, lookup: lookupPublicAddresses, signal }
    const connection = request(url, options, response => {
      resolve({ status: response.statusCode ?? 0, location: response.headers.location })
      response.destroy()
    })

    connection.once('error', reject)
    connection.end()
  })

const checkLink = async (input: string): Promise<string | undefined> => {
  const signal = AbortSignal.timeout(EXTERNAL_LINK_TIMEOUT_MS)
  const visited = new Set<string>()

  const visit = async (url: URL | null): Promise<string | undefined> => {
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      return 'Expected an HTTP or HTTPS URL without credentials'

    const hostname = url.hostname.replaceAll(/^\[|\]$/gu, '')
    if (isIP(hostname) ? !isPublicAddress(hostname) : /(?:^|\.)(?:localhost|local)\.?$/u.test(hostname))
      return NONPUBLIC_ADDRESS_REASON

    url.hash = ''
    if (visited.has(url.href)) return 'Redirect loop'
    if (visited.size > MAX_EXTERNAL_LINK_REDIRECTS) return 'Too many redirects'
    visited.add(url.href)

    const head = await readHeaders(url, signal, 'HEAD')
    const { status, location } = HTTP_RETRY_GET_STATUSES.has(head.status) ? await readHeaders(url, signal, 'GET') : head

    if (HTTP_REDIRECT_STATUSES.has(status)) {
      return location ? visit(URL.parse(location, url)) : 'Redirect without a location'
    }

    return status >= HTTP_SUCCESS_MIN_STATUS && status <= HTTP_SUCCESS_MAX_STATUS ? undefined : `HTTP ${status}`
  }

  try {
    return await visit(URL.parse(input))
  } catch (error) {
    if (signal.aborted) return 'Request timed out'
    return error instanceof Error && error.message === NONPUBLIC_ADDRESS_REASON
      ? NONPUBLIC_ADDRESS_REASON
      : 'Request failed'
  }
}

export const checkExternalLinks = async (urls: readonly string[]): Promise<Map<string, string>> => {
  const remaining = urls.values()
  const failures = new Map<string, string>()

  const work = async (): Promise<void> => {
    const next = remaining.next()
    if (next.done) return

    const reason = await checkLink(next.value)
    if (reason) failures.set(next.value, reason)

    return work()
  }

  await Promise.all(Array.from({ length: Math.min(MAX_EXTERNAL_LINK_CONCURRENCY, urls.length) }, work))

  return failures
}
