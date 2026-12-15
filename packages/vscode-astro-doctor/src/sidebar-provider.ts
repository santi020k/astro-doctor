import { randomBytes } from 'node:crypto'

import type * as vscode from 'vscode'

import { NONCE_BYTES } from './constants'
import { buildSidebarHtml } from './sidebar-html'

export interface HealthScoreData {
  readonly errorCount: number
  readonly fileCount: number
  readonly score: number
  readonly scoreBreakdown: {
    readonly accessibility: number
    readonly 'best-practices': number
    readonly performance: number
    readonly security: number
  }
  readonly scoreLabel: string
  readonly warningCount: number
}

export interface TopIssueData extends FileLocation {
  readonly category: string
  readonly message: string
  readonly ruleId: string
  readonly severity: 'error' | 'warning'
}

interface FileLocation {
  readonly column: number
  readonly filePath: string
  readonly line: number
}

type WebviewMessage =
  | { readonly data: HealthScoreData; readonly topIssues: TopIssueData[]; readonly type: 'update' }
  | { readonly message: string; readonly type: 'error' | 'disabled' }
  | { readonly type: 'loading' }

export class AstroDoctorSidebarProvider implements vscode.WebviewViewProvider {
  public static readonly VIEW_TYPE = 'astroDoctor.sidebar'

  private currentMessage: WebviewMessage = { type: 'loading' }
  private latestTopIssues: TopIssueData[] = []
  private openFileCallback?: (location: FileLocation) => void
  private view?: vscode.WebviewView

  public onOpenFile(callback: (location: FileLocation) => void): void {
    this.openFileCallback = callback
  }

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView
    webviewView.webview.options = { enableScripts: true, localResourceRoots: [] }

    webviewView.webview.onDidReceiveMessage(async (message: { index?: number; type: string }) => {
      if (message.type === 'ready') {
        await webviewView.webview.postMessage(this.currentMessage)
      } else if (message.type === 'openFile' && typeof message.index === 'number') {
        const issue = this.latestTopIssues[message.index]

        if (issue) this.openFileCallback?.({ filePath: issue.filePath, line: issue.line, column: issue.column })
      }
    })

    webviewView.webview.html = buildSidebarHtml(randomBytes(NONCE_BYTES).toString('hex'))
  }

  public setError(message: string): Promise<void> {
    return this.send({ message, type: 'error' })
  }

  public setDisabled(): Promise<void> {
    return this.send({ message: 'Turn on astroDoctor.enable in Settings to scan this workspace.', type: 'disabled' })
  }

  public setLoading(): Promise<void> {
    return this.send({ type: 'loading' })
  }

  public update(data: HealthScoreData): Promise<void> {
    return this.send({ data, topIssues: this.latestTopIssues, type: 'update' })
  }

  public async updateTopIssues(issues: TopIssueData[]): Promise<void> {
    this.latestTopIssues = issues

    if (this.currentMessage.type === 'update') await this.update(this.currentMessage.data)
  }

  private async send(message: WebviewMessage): Promise<void> {
    this.currentMessage = message
    await this.view?.webview.postMessage(message)
  }
}
