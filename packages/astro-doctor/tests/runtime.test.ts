import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test, vi } from 'vitest'

import { runRuntime } from '../src/analysis/commands.js'
import { analyzeRuntime, formatRuntime } from '../src/analysis/runtime.js'
import { computeLayoutShift } from '../src/utils/compute-layout-shift.js'

const browser = vi.hoisted(() => ({
  close: vi.fn(),
  startTracing: vi.fn(),
  stopTracing: vi.fn().mockResolvedValue(Buffer.from('{"traceEvents":[]}')),
  newPage: vi.fn()
}))

vi.mock('playwright-core', () => ({ chromium: { launch: vi.fn().mockResolvedValue(browser) } }))

describe('runtime analysis', () => {
  afterEach(() => vi.clearAllMocks())

  test('uses the highest layout shift session, with a gap of 1s or a 5s window starting a new session', () => {
    const times = [0, 900, 1800, 2700, 3600, 4500, 5000, 6000, 6200]
    const shifts = times.map(startTime => ({ startTime, value: 0.1 }))

    expect(computeLayoutShift(shifts)).toBe(0.6)
    expect(computeLayoutShift(shifts.slice(-3))).toBe(0.2)
    expect(computeLayoutShift([])).toBe(0)
  })

  test.each(['file:///etc/hosts', 'javascript:alert(1)', 'not a URL', 'https://user:password@example.org'])(
    'rejects an unsupported URL %s before opening a browser',
    async url => {
      await expect(analyzeRuntime(url)).rejects.toThrow('HTTP')
      expect(browser.newPage).not.toHaveBeenCalled()
    }
  )

  test('reports observed metrics and issues, strips query data and writes a trace only on request', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'astro-doctor-runtime-'))
    const trace = join(directory, 'trace.json')
    const sample = {
      ttfbMs: 120,
      fcpMs: 230,
      lcpMs: 3200,
      longTaskCount: 2,
      longTaskMs: 128,
      scriptCount: 2,
      scriptBytes: 12345,
      shifts: [{ startTime: 1, value: 0.24 }],
      islands: [
        { directive: 'load', component: '/Counter.js', hydrated: true },
        { directive: 'visible', component: '/Footer.js', hydrated: false }
      ]
    }
    browser.newPage.mockResolvedValue({
      on: vi.fn(),
      goto: vi.fn().mockResolvedValue({ status: () => 200, ok: () => true }),
      evaluate: vi.fn().mockResolvedValue(sample)
    })

    try {
      const result = await analyzeRuntime('https://example.com/docs?private=secret#hash', { waitMs: 0, trace })

      expect(result.url).toBe('https://example.com/docs')
      expect(result.metrics).toMatchObject({ lcpMs: 3200, cls: 0.24, longTaskCount: 2, scriptBytes: 12345 })
      expect(result.islands).toEqual(sample.islands)
      expect(result.issues.length).toBeGreaterThanOrEqual(3)
      expect(formatRuntime(result)).toContain('Counter.js')
      expect(JSON.stringify(result)).not.toContain('secret')
      expect(readFileSync(trace, 'utf8')).toContain('traceEvents')
      expect(browser.startTracing).toHaveBeenCalledOnce()
      expect(browser.close).toHaveBeenCalledOnce()
      const annotations = await runRuntime([
        'runtime',
        'https://example.com/docs?private=secret',
        '--wait-ms=0',
        '--format=github'
      ])
      expect(annotations).toContain('title=runtime::LCP')
      expect(annotations).not.toContain('secret')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test('preserves existing trace files', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'astro-doctor-existing-'))
    const trace = join(directory, 'trace.json')

    try {
      writeFileSync(trace, 'existing')
      await expect(analyzeRuntime('http://localhost', { trace })).rejects.toThrow('exists')
      expect(readFileSync(trace, 'utf8')).toBe('existing')
      expect(browser.newPage).not.toHaveBeenCalled()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test('closes the browser after an HTTP error and never creates a default trace', async () => {
    browser.newPage.mockResolvedValue({
      on: vi.fn(),
      goto: vi.fn().mockResolvedValue({ status: () => 404, ok: () => false })
    })

    await expect(analyzeRuntime('http://localhost/no-page')).rejects.toThrow('404')
    expect(browser.close).toHaveBeenCalledOnce()
    expect(browser.startTracing).not.toHaveBeenCalled()
  })
})
