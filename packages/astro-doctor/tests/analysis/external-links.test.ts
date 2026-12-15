import type { LookupAddress, LookupAllOptions } from 'node:dns'
import { EventEmitter } from 'node:events'
import type { RequestOptions } from 'node:http'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { checkExternalLinks } from '../../src/analysis/external-links.js'
import { lookupPublicAddresses } from '../../src/utils/lookup-public-addresses.js'

const network = vi.hoisted(() => ({
  request: vi.fn<(url: URL, options: RequestOptions, respond: (response: object) => void) => EventEmitter>(),
  lookup:
    vi.fn<
      (
        host: string,
        options: LookupAllOptions,
        receive: (error: Error | null, records: LookupAddress[]) => void
      ) => void
    >()
}))

vi.mock('node:http', () => ({ request: network.request }))
vi.mock('node:https', () => ({ request: network.request }))
vi.mock('node:dns', () => ({ lookup: network.lookup }))

interface Response {
  readonly statusCode: number
  readonly location?: string
}

const destroy = vi.fn()
const link = 'https://example.org/path'

describe('external link verification', () => {
  let responses: Response[]
  let peak: number
  let active: number

  beforeEach(() => {
    peak = 0
    active = 0
    responses = []
    network.request.mockImplementation((_url, options, respond) => {
      const request = new EventEmitter()
      const end = () => {
        active++
        peak = Math.max(active, peak)
        const response = responses.shift()
        queueMicrotask(() => {
          active--
          if (options.signal?.aborted || !response) {
            request.emit('error', new Error('private connection details'))
            return
          }
          respond({ statusCode: response.statusCode, headers: { location: response.location }, destroy })
        })
      }
      return Object.assign(request, { end })
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.resetAllMocks()
  })

  test('follows relative and absolute redirects and retries HEAD with a body-free GET on refusal', async () => {
    responses.push(
      { statusCode: 301, location: './docs' },
      { statusCode: 307, location: 'http://other.example.org/' },
      { statusCode: 405 },
      { statusCode: 200 }
    )
    expect(await checkExternalLinks([link])).toEqual(new Map())
    expect(network.request.mock.calls.map(([url, options]) => [url.href, options.method])).toEqual([
      [link, 'HEAD'],
      ['https://example.org/docs', 'HEAD'],
      ['http://other.example.org/', 'HEAD'],
      ['http://other.example.org/', 'GET']
    ])
    expect(destroy).toHaveBeenCalledTimes(4)
    for (const [, options] of network.request.mock.calls)
      expect(options).toMatchObject({ agent: false, lookup: lookupPublicAddresses })
  })

  test('returns failures only and limits parallel requests', async () => {
    const urls = Array.from({ length: 12 }, (_, index) => `${link}/${index}`)
    responses.push({ statusCode: 404 }, { statusCode: 500 }, ...urls.map(() => ({ statusCode: 204 })))
    expect(await checkExternalLinks(urls)).toEqual(
      new Map([
        [urls[0], 'HTTP 404'],
        [urls[1], 'HTTP 500']
      ])
    )
    expect(peak).toBe(4)
  })

  test.each([
    'https://example.org:password@example.org/',
    'file:///tmp/secret',
    'bad URL',
    'http://localhost/',
    'http://test.localhost./',
    'https://127.1/',
    'http://0x7f000001/',
    'https://[::1]/',
    'https://[::ffff:127.0.0.1]/',
    'http://[fc00::1]/',
    'http://[2002:7f00:1::]/',
    'http://169.254.169.254/',
    'http://192.168.1.1/',
    'https://172.31.0.1/',
    'https://100.64.0.1/',
    'https://10.0.0.1/'
  ])('declines unsafe targets before connecting to %s', async url => {
    expect((await checkExternalLinks([url])).get(url)).toBeTruthy()
    expect(network.request).not.toHaveBeenCalled()
  })

  test.each(['https://user:password@example.org', 'http://127.0.0.1/', 'file:///tmp/secret'])(
    'checks redirected destinations before requesting %s',
    async location => {
      responses.push({ statusCode: 302, location })
      expect((await checkExternalLinks([link])).get(link)).toBeTruthy()
      expect(network.request).toHaveBeenCalledOnce()
    }
  )

  test('reports loops, missing redirect targets and overly long redirect chains', async () => {
    responses.push({ statusCode: 301, location: '#fragment' })
    expect((await checkExternalLinks([link])).get(link)).toMatch(/loop/iu)
    responses.push({ statusCode: 302 })
    expect((await checkExternalLinks([link])).get(link)).toMatch(/location/iu)
    responses.push(...Array.from({ length: 6 }, (_, index) => ({ statusCode: 308, location: `/${index}` })))
    expect((await checkExternalLinks([link])).get(link)).toMatch(/too many/iu)
  })

  test('handles network errors and timeouts without disclosing connection details', async () => {
    expect((await checkExternalLinks([link])).get(link)).toBe('Request failed')
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort())
    expect((await checkExternalLinks([link])).get(link)).toMatch(/timed out/iu)
  })

  test('blocks nonpublic DNS answers even when mixed with public addresses', () => {
    const receive = vi.fn()
    const records = [
      { address: '8.8.8.8', family: 4 },
      { address: '10.0.1.1', family: 4 }
    ]
    network.lookup.mockImplementation((_hostname, _options, callback) => {
      callback(null, records)
    })
    lookupPublicAddresses('example.org', { all: true }, receive)
    expect(receive).toHaveBeenCalledWith(expect.any(Error), [])
  })

  test('connects using only the validated DNS answers in either Node lookup mode', () => {
    const receive = vi.fn()
    const records: LookupAddress[] = [
      { address: '8.8.8.8', family: 4 },
      { address: '2606:4700::1111', family: 6 }
    ]
    network.lookup.mockImplementation((_hostname, _options, callback) => {
      callback(null, records)
    })
    lookupPublicAddresses('example.org', { all: true }, receive)
    expect(receive).toHaveBeenCalledWith(null, records)
    lookupPublicAddresses('example.org', {}, receive)
    expect(receive).toHaveBeenCalledWith(null, '8.8.8.8', 4)
  })
})
