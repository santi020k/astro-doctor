import { existsSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

import { chromium } from 'playwright-core'

import {
  DEFAULT_OBSERVATION_MS,
  HIGH_LAYOUT_SHIFT_SCORE,
  MAX_OBSERVATION_MS,
  RUNTIME_NAVIGATION_TIMEOUT_MS,
  SLOW_LCP_MS,
  TRACE_FILE_MODE
} from '../constants.js'
import { computeLayoutShift } from '../utils/compute-layout-shift.js'
import { measurePage } from '../utils/measure-page.js'

interface RuntimeOptions {
  readonly waitMs?: number
  readonly trace?: string
}

const launchBrowser = async () => {
  try {
    return await chromium.launch()
  } catch {
    try {
      return await chromium.launch({ channel: 'chrome' })
    } catch (error) {
      throw new Error(
        'Cannot launch a browser. Install Chrome or run pnpm dlx playwright-core@1.64.0 install chromium.',
        { cause: error }
      )
    }
  }
}

export const analyzeRuntime = async (input: string, options: RuntimeOptions = {}) => {
  const url = URL.parse(input)
  const waitMs = options.waitMs ?? DEFAULT_OBSERVATION_MS

  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Provide an HTTP or HTTPS page URL without embedded credentials.')
  }

  if (!Number.isSafeInteger(waitMs) || waitMs < 0 || waitMs > MAX_OBSERVATION_MS) {
    throw new Error(`--wait-ms must be an integer from 0 to ${MAX_OBSERVATION_MS}.`)
  }

  if (options.trace && existsSync(options.trace)) throw new Error('Trace file already exists. Choose a new path.')

  const browser = await launchBrowser()

  try {
    const page = await browser.newPage()
    let pageErrors = 0
    page.on('pageerror', () => {
      pageErrors++
    })

    if (options.trace) await browser.startTracing(page, { screenshots: false })

    const response = await page
      .goto(url.href, { timeout: RUNTIME_NAVIGATION_TIMEOUT_MS, waitUntil: 'load' })
      .catch((error: unknown) => {
        throw new Error(`Could not load ${url.origin}. Check the server and URL.`, { cause: error })
      })

    if (!response?.ok()) throw new Error(`Page load failed (HTTP ${response?.status() ?? 'unknown'}).`)

    await wait(waitMs)
    const { shifts, islands, ...timings } = await page.evaluate(measurePage)
    const metrics = { ...timings, cls: computeLayoutShift(shifts) }
    const issues: string[] = []

    if (metrics.lcpMs !== null && metrics.lcpMs > SLOW_LCP_MS)
      issues.push('LCP exceeded 2.5 s. Check the main image, fonts and server response.')
    if (metrics.cls > HIGH_LAYOUT_SHIFT_SCORE)
      issues.push('Layout shift exceeded 0.1. Reserve space for images and islands.')
    if (metrics.longTaskCount)
      issues.push('Long tasks ran on the main thread. Inspect the trace for costly scripts or hydration.')
    if (islands.some(island => !island.hydrated && ['load', 'only'].includes(island.directive))) {
      issues.push(
        'Some eager islands were still waiting. Check client errors and module downloads or extend --wait-ms.'
      )
    }
    if (pageErrors) issues.push(`${pageErrors} uncaught page errors. Check the browser console.`)

    if (options.trace) {
      const trace = await browser.stopTracing()

      writeFileSync(options.trace, trace, { flag: 'wx', mode: TRACE_FILE_MODE })
    }

    return { url: url.origin + url.pathname, waitMs, metrics, islands, pageErrors, issues, trace: options.trace }
  } finally {
    await browser.close()
  }
}

const duration = (milliseconds: number | null) => (milliseconds === null ? 'unavailable' : `${milliseconds} ms`)

export const formatRuntime = (report: Awaited<ReturnType<typeof analyzeRuntime>>): string => {
  const { metrics, islands } = report
  const lines = [
    `${report.url} · Chromium · ${report.waitMs} ms after load`,
    `TTFB ${duration(metrics.ttfbMs)} · FCP ${duration(metrics.fcpMs)} · LCP ${duration(metrics.lcpMs)} · CLS ${metrics.cls}`,
    `${metrics.scriptCount} script requests · ${metrics.scriptBytes} encoded bytes reported · ${metrics.longTaskCount} long tasks (${metrics.longTaskMs} ms)`,
    `${islands.filter(island => island.hydrated).length}/${islands.length} islands hydrated`
  ]

  for (const island of islands) {
    lines.push(`  ${island.hydrated ? 'hydrated' : 'pending'}  client:${island.directive}  ${island.component}`)
  }

  for (const issue of report.issues) lines.push(`  Review  ${issue}`)
  if (report.trace) lines.push(`Chrome trace written to ${report.trace}`)

  return lines.join('\n')
}
