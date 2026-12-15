import * as path from 'node:path'

import * as vscode from 'vscode'
import {
  type ClientCapabilities,
  type Executable,
  type FeatureState,
  LanguageClient,
  type LanguageClientOptions,
  type ServerOptions,
  type StaticFeature,
  TransportKind
} from 'vscode-languageclient/node'
import { AstroDoctorSidebarProvider, type HealthScoreData, type TopIssueData } from './sidebar-provider'
import { resolveNodeCommand } from './utils/resolve-node-command'

const noop = (): void => {
  // intentionally swallows errors from fire-and-forget calls
}

const CLIENT_ID = 'astroDoctor'
const CLIENT_NAME = 'Astro Doctor'
const COMMAND_SCAN_FILE = 'astro-doctor.scanFile'
const COMMAND_FIX_ALL = 'astro-doctor.fixAll'
const COMMAND_RESTART = 'astro-doctor.restart'
const COMMAND_SHOW_OUTPUT = 'astro-doctor.showOutput'
const COMMAND_OPEN_DOCS = 'astro-doctor.openDocs'
const SERVER_STATUS_METHOD = 'experimental/serverStatus'
const HEALTH_SCORE_METHOD = 'experimental/healthScore'
const TOP_ISSUES_METHOD = 'experimental/topIssues'
const STATUS_BAR_PRIORITY = 100
const ENV_LOCAL = 'local'
const ENV_PRODUCTION = 'production'

interface ServerStatusParams {
  readonly health: 'error' | 'ok' | 'warning'
  readonly message?: string
  readonly quiescent: boolean
}

const IS_WINDOWS = process.platform === 'win32'
const ACTIVE_FILE_COMMANDS = new Set([COMMAND_FIX_ALL, COMMAND_SCAN_FILE])
let client: LanguageClient | undefined

interface ExtensionRuntime {
  readonly environment: string
  readonly preferWorkspaceServer: boolean
}

interface ResolvedServer {
  readonly args: string[]
  readonly command: string
  readonly shell: boolean
}

export const resolveRuntime = (context: vscode.ExtensionContext): ExtensionRuntime => {
  const configuredEnvironment = process.env.ASTRO_DOCTOR_EXTENSION_ENV?.trim()

  if (configuredEnvironment === ENV_LOCAL) {
    return { environment: ENV_LOCAL, preferWorkspaceServer: true }
  }

  if (configuredEnvironment === ENV_PRODUCTION) {
    return { environment: ENV_PRODUCTION, preferWorkspaceServer: false }
  }

  return context.extensionMode === vscode.ExtensionMode.Development
    ? { environment: ENV_LOCAL, preferWorkspaceServer: true }
    : { environment: ENV_PRODUCTION, preferWorkspaceServer: false }
}

export const resolveConfiguredServer = (configuration: vscode.WorkspaceConfiguration): ResolvedServer | undefined => {
  const explicitPath = configuration.get<string>('serverPath', '').trim()

  return explicitPath.length > 0 ? { args: ['experimental-lsp'], command: explicitPath, shell: false } : undefined
}

export const resolveDevelopmentServer = async (extensionPath: string): Promise<ResolvedServer | undefined> => {
  const developmentServer = path.join(extensionPath, '..', 'astro-doctor', 'dist', 'bin', 'astro-doctor.js')

  try {
    await vscode.workspace.fs.stat(vscode.Uri.file(developmentServer))

    return {
      args: [developmentServer, 'experimental-lsp'],
      command: process.execPath,
      shell: false
    }
  } catch {
    return undefined
  }
}

export const resolveWorkspaceServer = async (): Promise<ResolvedServer | undefined> => {
  const binName = IS_WINDOWS ? 'astro-doctor.cmd' : 'astro-doctor'

  const candidates = (vscode.workspace.workspaceFolders ?? []).map(async folder => {
    const localBin = path.join(folder.uri.fsPath, 'node_modules', '.bin', binName)

    await vscode.workspace.fs.stat(vscode.Uri.file(localBin))

    return { args: ['experimental-lsp'], command: localBin, shell: IS_WINDOWS }
  })

  const results = await Promise.allSettled(candidates)

  return results.find(result => result.status === 'fulfilled')?.value
}

export const resolveBundledServer = async (extensionPath: string): Promise<string | undefined> => {
  const bundledServer = path.join(extensionPath, 'dist', 'server.mjs')

  try {
    await vscode.workspace.fs.stat(vscode.Uri.file(bundledServer))

    return bundledServer
  } catch {
    return undefined
  }
}

const showMissingServer = async (outputChannel: vscode.OutputChannel): Promise<void> => {
  const message = `${CLIENT_NAME}: language server not found. Reinstall the extension, install @santi020k/astro-doctor locally, or set astroDoctor.serverPath.`

  outputChannel.appendLine(message)

  await vscode.window.showErrorMessage(message)
}

export const getStartFailureMessage = (error: unknown): string => {
  const errorMessage = error instanceof Error ? error.message : String(error)

  return errorMessage.includes('ENOENT') && errorMessage.toLowerCase().includes('node')
    ? `${CLIENT_NAME}: Node.js was not found. Install Node.js ^22.22.3, ^24.16.0, or >=26.3.0, or set astroDoctor.nodePath to its executable.`
    : `${CLIENT_NAME}: failed to start. Reinstall the extension, install @santi020k/astro-doctor locally, or set astroDoctor.serverPath.`
}

const showStartFailure = async (outputChannel: vscode.OutputChannel, error: unknown): Promise<void> => {
  outputChannel.appendLine(
    `Failed to start the Astro Doctor language server: ${error instanceof Error ? error.message : String(error)}`
  )

  await vscode.window.showErrorMessage(getStartFailureMessage(error))
}

const createExecutable = (resolved: ResolvedServer): Executable => {
  const nodeOptions = process.env.NODE_OPTIONS ?? ''

  return {
    args: resolved.args,
    command: resolved.command,
    options: {
      env: {
        ...process.env,
        NODE_OPTIONS: `${nodeOptions} --no-deprecation`.trim()
      },
      shell: resolved.shell
    },
    transport: TransportKind.stdio
  }
}

const createExecutableServerOptions = (resolved: ResolvedServer): ServerOptions => {
  const executable = createExecutable(resolved)

  return {
    debug: executable,
    run: executable
  }
}

const createBundledServerOptions = (serverModule: string, nodeCommand: string): ServerOptions =>
  createExecutableServerOptions({
    args: [serverModule, '--stdio'],
    command: nodeCommand,
    shell: false
  })

export const createServerOptions = async (
  configuration: vscode.WorkspaceConfiguration,
  extensionPath: string,
  outputChannel: vscode.OutputChannel,
  runtime: ExtensionRuntime
): Promise<ServerOptions | undefined> => {
  const configuredServer = resolveConfiguredServer(configuration)

  if (configuredServer) return createExecutableServerOptions(configuredServer)

  if (runtime.preferWorkspaceServer) {
    const developmentServer = await resolveDevelopmentServer(extensionPath)

    if (developmentServer) return createExecutableServerOptions(developmentServer)

    const workspaceServer = await resolveWorkspaceServer()

    if (workspaceServer) return createExecutableServerOptions(workspaceServer)
  }

  const bundledServer = await resolveBundledServer(extensionPath)

  if (bundledServer) {
    const nodeCommand = await resolveNodeCommand(configuration, outputChannel)

    return createBundledServerOptions(bundledServer, nodeCommand)
  }

  if (!runtime.preferWorkspaceServer) {
    const workspaceServer = await resolveWorkspaceServer()

    if (workspaceServer) return createExecutableServerOptions(workspaceServer)
  }

  await showMissingServer(outputChannel)

  return undefined
}

export const renderStatus = (item: vscode.StatusBarItem, status: ServerStatusParams): void => {
  if (!status.quiescent) {
    item.text = '$(sync~spin) Astro Doctor'

    item.tooltip = status.message ?? `${CLIENT_NAME}: scanning…`

    return
  }

  if (status.health === 'error') {
    item.text = '$(error) Astro Doctor'
  } else if (status.health === 'warning') {
    item.text = '$(warning) Astro Doctor'
  } else {
    item.text = '$(check) Astro Doctor'
  }

  item.tooltip = status.message ?? `${CLIENT_NAME}: ready`
}

export const createServerStatusFeature = (): StaticFeature => ({
  clear() {
    // no-op: required by StaticFeature interface
  },
  fillClientCapabilities(capabilities: ClientCapabilities) {
    capabilities.experimental ??= {}

    const experimental = capabilities.experimental as Record<string, unknown>

    experimental.serverStatusNotification = true
  },
  getState(): FeatureState {
    return { kind: 'static' }
  },
  initialize() {
    // no-op: required by StaticFeature interface
  }
})

export const activate = async (context: vscode.ExtensionContext): Promise<void> => {
  const runtime = resolveRuntime(context)
  const outputChannel = vscode.window.createOutputChannel(CLIENT_NAME, { log: true })

  outputChannel.appendLine(`${CLIENT_NAME}: using ${runtime.environment} environment`)

  const sidebarProvider = new AstroDoctorSidebarProvider()

  const configurationWatcher = vscode.workspace.createFileSystemWatcher('**/doctor.config.{ts,js,mjs,cjs,json,jsonc}')

  const workspaceWatcher = vscode.workspace.createFileSystemWatcher('**/{pnpm-workspace.yaml,package.json}')

  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, STATUS_BAR_PRIORITY)

  statusBarItem.name = CLIENT_NAME
  statusBarItem.command = `${AstroDoctorSidebarProvider.VIEW_TYPE}.focus`

  renderStatus(statusBarItem, { health: 'ok', message: `${CLIENT_NAME}: starting…`, quiescent: false })

  statusBarItem.show()

  let clientNotificationDisposables: vscode.Disposable[] = []

  sidebarProvider.onOpenFile(({ filePath, line, column }) => {
    const uri = vscode.Uri.file(filePath)

    Promise.resolve(vscode.window.showTextDocument(uri))
      .then(editor => {
        const targetPosition = new vscode.Position(Math.max(0, line - 1), Math.max(0, column - 1))

        editor.revealRange(new vscode.Range(targetPosition, targetPosition), vscode.TextEditorRevealType.InCenter)

        editor.selection = new vscode.Selection(targetPosition, targetPosition)

        return editor
      })
      .catch(noop)
  })

  const stopClient = async (): Promise<void> => {
    const activeClient = client

    client = undefined

    for (const disposable of clientNotificationDisposables) disposable.dispose()

    clientNotificationDisposables = []

    if (activeClient !== undefined) await activeClient.stop()
  }

  const startClient = async (): Promise<void> => {
    const configuration = vscode.workspace.getConfiguration(CLIENT_ID)

    if (!configuration.get<boolean>('enable', true)) {
      statusBarItem.text = '$(circle-slash) Astro Doctor'

      statusBarItem.tooltip = `${CLIENT_NAME}: disabled`

      await sidebarProvider.setDisabled()

      return
    }

    renderStatus(statusBarItem, {
      health: 'ok',
      message: `${CLIENT_NAME}: starting…`,
      quiescent: false
    })

    await sidebarProvider.setLoading()

    const serverOptions = await createServerOptions(configuration, context.extensionPath, outputChannel, runtime)

    if (serverOptions === undefined) {
      renderStatus(statusBarItem, {
        health: 'error',
        message: `${CLIENT_NAME}: language server not found`,
        quiescent: true
      })

      await sidebarProvider.setError('Language server not found.')

      return
    }

    const clientOptions: LanguageClientOptions = {
      documentSelector: [{ language: 'astro', scheme: 'file' }],
      initializationOptions: {
        scanOnType: configuration.get<boolean>('scanOnType', true)
      },
      middleware: {
        executeCommand: async (command, commandArguments, forwardToServer) => {
          if (!ACTIVE_FILE_COMMANDS.has(command) || commandArguments.length > 0) {
            const result: unknown = await Promise.resolve(forwardToServer(command, commandArguments))

            return result
          }

          const activeDocumentUri = vscode.window.activeTextEditor?.document.uri.toString()

          if (activeDocumentUri === undefined) {
            await vscode.window.showInformationMessage(
              `${CLIENT_NAME}: open an Astro file in the editor to run this command.`
            )

            return
          }

          const result: unknown = await Promise.resolve(forwardToServer(command, [{ uri: activeDocumentUri }]))

          return result
        }
      },
      outputChannel,
      synchronize: {
        fileEvents: [configurationWatcher, workspaceWatcher]
      },
      traceOutputChannel: outputChannel
    }

    const languageClient = new LanguageClient(CLIENT_ID, CLIENT_NAME, serverOptions, clientOptions)

    client = languageClient

    languageClient.registerFeature(createServerStatusFeature())

    let hasScore = false

    clientNotificationDisposables = [
      languageClient.onNotification(SERVER_STATUS_METHOD, (status: ServerStatusParams) => {
        if (status.quiescent && status.health === 'ok' && hasScore) return

        hasScore = false
        renderStatus(statusBarItem, status)

        if (!status.quiescent) {
          sidebarProvider.setLoading().catch(noop)
        } else if (status.health !== 'ok') {
          sidebarProvider.setError(status.message ?? 'Server error').catch(noop)
        }
      }),
      languageClient.onNotification(HEALTH_SCORE_METHOD, (data: HealthScoreData) => {
        sidebarProvider.update(data).catch(noop)

        hasScore = true

        if (data.fileCount === 0) {
          statusBarItem.text = '$(circle-slash) Astro Doctor'
          statusBarItem.tooltip = 'No Astro files found. Open health report.'

          return
        }

        let icon = 'check'
        if (data.errorCount > 0) icon = 'error'
        else if (data.warningCount > 0) icon = 'warning'

        statusBarItem.text = `$(${icon}) Astro Doctor ${data.score}/100`
        statusBarItem.tooltip = [
          `Astro Doctor · Grade ${data.scoreLabel}`,
          `Files scanned  ${data.fileCount}   ·   Errors  ${data.errorCount}   ·   Warnings  ${data.warningCount}`,
          'Open health report'
        ].join('\n')
      }),
      languageClient.onNotification(TOP_ISSUES_METHOD, (issues: TopIssueData[]) => {
        sidebarProvider.updateTopIssues(issues).catch(noop)
      })
    ]

    try {
      await languageClient.start()
    } catch (error) {
      client = undefined

      for (const disposable of clientNotificationDisposables) disposable.dispose()

      clientNotificationDisposables = []

      renderStatus(statusBarItem, {
        health: 'error',
        message: `${CLIENT_NAME}: failed to start`,
        quiescent: true
      })

      await sidebarProvider.setError('Failed to start. Ensure Node.js is installed and astro-doctor is available.')

      await showStartFailure(outputChannel, error)
    }
  }

  const restartClient = async (): Promise<void> => {
    await stopClient()

    await startClient()
  }

  context.subscriptions.push(
    outputChannel,
    configurationWatcher,
    workspaceWatcher,
    statusBarItem,
    vscode.window.registerWebviewViewProvider(AstroDoctorSidebarProvider.VIEW_TYPE, sidebarProvider),
    vscode.commands.registerCommand(COMMAND_SHOW_OUTPUT, () => {
      outputChannel.show()
    }),
    vscode.commands.registerCommand(COMMAND_OPEN_DOCS, async (url: string) => {
      await vscode.env.openExternal(vscode.Uri.parse(url))
    }),
    vscode.commands.registerCommand(COMMAND_RESTART, async () => {
      await restartClient()
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration(CLIENT_ID)) restartClient().catch(noop)
    }),
    {
      dispose: () => {
        stopClient().catch(noop)
      }
    }
  )

  await startClient()
}

export const deactivate = (): Thenable<void> | undefined => client?.stop()
