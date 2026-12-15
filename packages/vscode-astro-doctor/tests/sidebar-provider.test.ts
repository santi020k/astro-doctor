import { beforeEach, describe, expect, test, vi } from 'vitest'
import type * as vscode from 'vscode'

import { buildSidebarHtml } from '../src/sidebar-html'
import { AstroDoctorSidebarProvider, type HealthScoreData, type TopIssueData } from '../src/sidebar-provider'

const makeHealthData = (overrides: Partial<HealthScoreData> = {}): HealthScoreData => ({
  errorCount: 0,
  fileCount: 5,
  score: 95,
  scoreBreakdown: {
    accessibility: 90,
    'best-practices': 85,
    performance: 100,
    security: 100
  },
  scoreLabel: 'A',
  warningCount: 1,
  ...overrides
})

const makeTopIssues = (): TopIssueData[] => [
  {
    category: 'performance',
    column: 1,
    filePath: '/src/pages/index.astro',
    line: 10,
    message: 'Use client:idle instead of client:load',
    ruleId: 'no-client-load-overuse',
    severity: 'warning'
  }
]

const makeWebviewView = () => {
  const postMessage = vi.fn<(message: unknown) => Promise<boolean>>().mockResolvedValue(true)
  const onDidReceiveMessage = vi.fn()
  return {
    webview: {
      html: '',
      onDidReceiveMessage,
      options: {} as vscode.WebviewOptions,
      postMessage
    }
  } as unknown as vscode.WebviewView
}

describe('buildSidebarHtml', () => {
  test('injects the nonce into the HTML output', () => {
    const nonce = 'testnonce123'
    const html = buildSidebarHtml(nonce)

    expect(html).toContain(`nonce="${nonce}"`)
  })

  test('contains a root element', () => {
    const html = buildSidebarHtml('abc')

    expect(html).toContain('id="root"')
  })

  test('includes a Content-Security-Policy meta tag', () => {
    const html = buildSidebarHtml('mynonce')

    expect(html).toContain('Content-Security-Policy')
  })

  test('includes the lang attribute on html element', () => {
    const html = buildSidebarHtml('x')

    expect(html).toContain('<html lang="en">')
  })

  test('uses the nonce for styles and scripts and avoids blocked inline style attributes', () => {
    const nonce = 'uniquenonce'
    const html = buildSidebarHtml(nonce)
    const occurrences = html.split(nonce).length - 1

    expect(occurrences).toBeGreaterThanOrEqual(4)
    expect(html).not.toMatch(/\sstyle\s*=/i)
  })

  test('keeps untrusted diagnostic and error content out of HTML', () => {
    const html = buildSidebarHtml('safe')

    expect(html).not.toContain('innerHTML')
    expect(html).toContain('.textContent = issue.message')
    expect(html).toContain('.textContent = filename')
    expect(html).toContain('.textContent = description')
  })
})

describe('AstroDoctorSidebarProvider', () => {
  test('exposes the correct VIEW_TYPE', () => {
    expect(AstroDoctorSidebarProvider.VIEW_TYPE).toBe('astroDoctor.sidebar')
  })

  describe('before resolveWebviewView is called', () => {
    test('retains errors until the view is ready', async () => {
      const provider = new AstroDoctorSidebarProvider()

      await provider.setError('something failed')

      const view = makeWebviewView()
      provider.resolveWebviewView(view)
      const handler = vi.mocked(view.webview.onDidReceiveMessage).mock.calls[0]?.[0]

      await handler?.({ type: 'ready' })
      expect(vi.mocked(view.webview, true).postMessage.mock.calls).toEqual([
        [{ message: 'something failed', type: 'error' }]
      ])
    })

    test('setLoading is a no-op', async () => {
      const provider = new AstroDoctorSidebarProvider()

      await expect(provider.setLoading()).resolves.not.toThrow()
    })

    test('update caches health data without posting', async () => {
      const provider = new AstroDoctorSidebarProvider()

      await expect(provider.update(makeHealthData())).resolves.not.toThrow()
    })
  })

  describe('after resolveWebviewView is called', () => {
    let provider: AstroDoctorSidebarProvider
    let webviewView: ReturnType<typeof makeWebviewView>
    let postMessage: ReturnType<typeof vi.fn>
    let onDidReceiveMessage: ReturnType<typeof vi.fn>

    beforeEach(() => {
      provider = new AstroDoctorSidebarProvider()
      webviewView = makeWebviewView()
      const webviewAsMock = webviewView.webview as unknown as {
        onDidReceiveMessage: ReturnType<typeof vi.fn>
        postMessage: ReturnType<typeof vi.fn>
      }
      postMessage = webviewAsMock.postMessage
      onDidReceiveMessage = webviewAsMock.onDidReceiveMessage

      provider.resolveWebviewView(webviewView)
    })

    test('sets html on the webview', () => {
      expect((webviewView.webview as { html: string }).html).toBeTruthy()
    })

    test('enables scripts on the webview', () => {
      expect(webviewView.webview.options).toMatchObject({ enableScripts: true })
    })

    test('registers onDidReceiveMessage handler', () => {
      expect(onDidReceiveMessage).toHaveBeenCalledOnce()
    })

    test('setError posts an error message', async () => {
      await provider.setError('Server crashed')

      expect(postMessage).toHaveBeenCalledWith({
        message: 'Server crashed',
        type: 'error'
      })
    })

    test('setLoading posts a loading message', async () => {
      await provider.setLoading()

      expect(postMessage).toHaveBeenCalledWith({ type: 'loading' })
    })

    test('update posts an update message with health data and top issues', async () => {
      const data = makeHealthData({ score: 72, scoreLabel: 'C' })

      await provider.update(data)

      expect(postMessage).toHaveBeenCalledWith({
        data,
        topIssues: [],
        type: 'update'
      })
    })

    test('updateTopIssues posts updated top issues alongside cached health data', async () => {
      const data = makeHealthData()
      const issues = makeTopIssues()

      await provider.update(data)
      postMessage.mockClear()

      await provider.updateTopIssues(issues)

      expect(postMessage).toHaveBeenCalledWith({
        data,
        topIssues: issues,
        type: 'update'
      })
    })

    test('updateTopIssues is a no-op when no health data has been set', async () => {
      const issues = makeTopIssues()

      await provider.updateTopIssues(issues)

      expect(postMessage).not.toHaveBeenCalled()
    })

    test('re-sends cached data when view becomes ready', async () => {
      const data = makeHealthData({ score: 88 })

      await provider.update(data)

      const secondView = makeWebviewView()
      const secondWebviewAsMock = secondView.webview as unknown as {
        onDidReceiveMessage: ReturnType<typeof vi.fn>
        postMessage: ReturnType<typeof vi.fn>
      }
      const secondPostMessage = secondWebviewAsMock.postMessage
      const secondOnDidReceiveMessage = secondWebviewAsMock.onDidReceiveMessage

      provider.resolveWebviewView(secondView)

      // Trigger the ready message from the webview
      const handler = secondOnDidReceiveMessage.mock.calls[0]?.[0] as (message: { type: string }) => void
      handler({ type: 'ready' })

      expect(secondPostMessage).toHaveBeenCalledWith(expect.objectContaining({ data, type: 'update' }))
    })
  })

  describe('onOpenFile callback', () => {
    test('opens only reported locations, including the column', async () => {
      const provider = new AstroDoctorSidebarProvider()
      const webviewView = makeWebviewView()
      const onOpenFile = vi.fn()

      provider.onOpenFile(onOpenFile)

      provider.resolveWebviewView(webviewView)

      const messageHandler = vi.mocked(webviewView.webview.onDidReceiveMessage).mock.calls[0]?.[0]
      await provider.updateTopIssues(makeTopIssues())

      await messageHandler?.({ filePath: '/src/page.astro', line: 5, type: 'openFile' })
      await messageHandler?.({ index: 1, type: 'openFile' })
      expect(onOpenFile).not.toHaveBeenCalled()

      await messageHandler?.({ index: 0, type: 'openFile' })
      expect(onOpenFile).toHaveBeenCalledWith({ filePath: '/src/pages/index.astro', line: 10, column: 1 })
    })

    test('ignores messages that are not openFile type', () => {
      const provider = new AstroDoctorSidebarProvider()
      const webviewView = makeWebviewView()
      const onOpenFile = vi.fn()

      provider.onOpenFile(onOpenFile)

      provider.resolveWebviewView(webviewView)

      const messageHandler = vi.mocked(webviewView.webview.onDidReceiveMessage).mock.calls[0]?.[0] as
        | ((msg: unknown) => void)
        | undefined

      messageHandler?.({ type: 'unknown' })

      expect(onOpenFile).not.toHaveBeenCalled()
    })
  })
})

describe('AstroDoctorSidebarProvider nonce generation', () => {
  test('generates a 32-character alphanumeric nonce', () => {
    const provider = new AstroDoctorSidebarProvider()
    const webviewView = makeWebviewView()

    provider.resolveWebviewView(webviewView)

    const html = (webviewView.webview as { html: string }).html
    const nonceMatch = /nonce="([A-Za-z0-9]+)"/.exec(html)

    expect(nonceMatch).not.toBeNull()
    expect(nonceMatch?.[1]).toHaveLength(32)
    expect(nonceMatch?.[1]).toMatch(/^[A-Za-z0-9]+$/)
  })

  test('generates a unique nonce for each view', () => {
    const providerA = new AstroDoctorSidebarProvider()
    const providerB = new AstroDoctorSidebarProvider()
    const viewA = makeWebviewView()
    const viewB = makeWebviewView()

    providerA.resolveWebviewView(viewA)
    providerB.resolveWebviewView(viewB)

    const nonceA = /nonce="([A-Za-z0-9]+)"/.exec((viewA.webview as { html: string }).html)?.[1]
    const nonceB = /nonce="([A-Za-z0-9]+)"/.exec((viewB.webview as { html: string }).html)?.[1]

    expect(nonceA).not.toBe(nonceB)
  })
})
